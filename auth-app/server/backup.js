// backup.js — snapshots of the system, and restoring them.
//
// WHAT a backup holds: settings, role names, users (name, roles, password hash,
// created date) and all records. Not included: login sessions, 2FA secrets and
// 2FA backup codes (a backup file must not be a way around 2FA).
//
// WHAT a restore does (as your lecturer described): it brings back the
// CONFIGURATION: system settings and which roles each user had. It does NOT
// change the data: users are not added or removed, and records are not touched.
// Example: on 1 Oct you made Ama an admin and took a backup. On 2 Oct her role
// was changed. Restoring the 1 Oct backup gives her the admin role back.
import db from "./db.js";
import { getRoles, setRoles } from "./admin.js";
import { logEvent } from "./audit.js";
import { HttpError } from "./http.js";
import { getSettings, saveSettings, validateSettings } from "./settings.js";

const FORMAT_VERSION = 1;

function snapshot(createdBy) {
  const users = db
    .prepare("SELECT id, username, password_hash, created_at FROM users ORDER BY id")
    .all()
    .map((u) => ({
      username: u.username,
      roles: getRoles(u.id),
      passwordHash: u.password_hash,
      createdAt: u.created_at,
    }));
  const records = db.prepare("SELECT id, title, body, created_by, created_at, updated_by, updated_at FROM records ORDER BY id").all();
  return {
    format: FORMAT_VERSION,
    createdAt: Date.now(),
    createdBy,
    settings: getSettings(),
    roles: db.prepare("SELECT name FROM roles ORDER BY id").all().map((r) => r.name),
    users,
    records,
  };
}

export function createBackup({ by, trigger = "manual", ip = "" }) {
  const content = snapshot(by);
  const summary = { users: content.users.length, records: content.records.length, roles: content.roles.length };
  const info = db
    .prepare("INSERT INTO backups (created_at, created_by, trigger, summary, content) VALUES (?, ?, ?, ?, ?)")
    .run(content.createdAt, by, trigger, JSON.stringify(summary), JSON.stringify(content));

  // Keep only the newest N backups
  const keep = getSettings().backup_keep;
  db.prepare("DELETE FROM backups WHERE id NOT IN (SELECT id FROM backups ORDER BY id DESC LIMIT ?)").run(keep);

  logEvent({ actor: by, action: "backup_created", target: `backup #${info.lastInsertRowid}`, detail: { trigger, ...summary }, ip });
  return { id: Number(info.lastInsertRowid), createdAt: content.createdAt, createdBy: by, trigger, summary };
}

export function listBackups() {
  return db
    .prepare("SELECT id, created_at, created_by, trigger, summary, length(content) AS bytes FROM backups ORDER BY id DESC")
    .all()
    .map((b) => ({ ...b, summary: JSON.parse(b.summary) }));
}

export function getBackup(id) {
  const row = db.prepare("SELECT * FROM backups WHERE id = ?").get(id);
  if (!row) throw new HttpError(404, "Backup not found");
  return row;
}

// Check an uploaded/stored backup before trusting it
function validateContent(content) {
  const bad = (m) => new HttpError(400, `Not a valid backup: ${m}`);
  if (!content || typeof content !== "object" || content.format !== FORMAT_VERSION) throw bad("unknown format");
  if (!Array.isArray(content.users) || !content.settings) throw bad("missing users or settings");
  const allowed = db.prepare("SELECT name FROM roles").all().map((r) => r.name);
  const users = content.users.map((u) => {
    if (!u || typeof u.username !== "string" || !Array.isArray(u.roles)) throw bad("bad user entry");
    for (const r of u.roles) if (!allowed.includes(r)) throw bad(`unknown role ${String(r).slice(0, 20)}`);
    return { username: u.username, roles: [...new Set(u.roles)] };
  });
  return { settings: validateSettings(content.settings), users };
}

export function restoreConfig({ content, by, byUserId, ip = "" }) {
  const clean = validateContent(content); // fail BEFORE changing anything

  // Safety net: snapshot the current state first, so a restore can itself be undone
  const safety = createBackup({ by, trigger: "pre-restore", ip });

  const restored = [];
  const missing = [];
  let skippedSelf = false;
  db.transaction(() => {
    saveSettings(clean.settings);
    for (const u of clean.users) {
      const row = db.prepare("SELECT id FROM users WHERE username = ?").get(u.username);
      if (!row) missing.push(u.username); // user no longer exists: we do NOT recreate users
      else if (row.id === byUserId) skippedSelf = true; // never change the roles of the person restoring
      else if (u.roles.length) {
        setRoles(row.id, u.roles);
        restored.push(u.username);
      }
    }
  })();

  const result = { restoredRoles: restored, missingUsers: missing, skippedSelf, safetyBackupId: safety.id };
  logEvent({ actor: by, action: "backup_restored", target: "configuration", detail: { rolesRestored: restored.length, missing: missing.length }, ip });
  return result;
}

// ---------- Scheduled backups ----------
// Called every minute: if the interval setting says it's time, take a backup.
export function runScheduledBackup(now = Date.now()) {
  const minutes = getSettings().backup_interval_minutes;
  if (!minutes) return null; // 0 = automatic backups off
  const last = db.prepare("SELECT created_at FROM backups WHERE trigger = 'scheduled' ORDER BY id DESC LIMIT 1").get();
  if (last && now - last.created_at < minutes * 60_000) return null;
  return createBackup({ by: "system", trigger: "scheduled" });
}

export function startBackupScheduler() {
  const timer = setInterval(() => {
    try {
      runScheduledBackup();
    } catch (e) {
      console.error("scheduled backup failed:", e.message);
    }
  }, 60_000);
  timer.unref();
}
