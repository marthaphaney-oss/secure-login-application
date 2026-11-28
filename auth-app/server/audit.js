// audit.js — the audit trail, kept in its OWN database file (audit.db).
//
// Two tables:
//   audit_log      every important action: who, what, when, from where
//   deleted_users  a permanent record of every account that was deleted
//
// Why a separate file? Deleting a user from the main database must not erase
// the evidence that the user existed. The tables are append-only (SQLite
// triggers refuse UPDATE and DELETE), and each log row stores a hash of the
// row before it, so editing or removing an old row breaks the chain and
// verifyChain() shows exactly where. That is what "non-repudiation" means in
// practice: an administrator can't quietly deny or rewrite what happened.
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";

const here = path.dirname(fileURLToPath(import.meta.url));
const auditPath =
  process.env.AUDIT_DB_PATH ||
  (process.env.DB_PATH
    ? path.join(path.dirname(process.env.DB_PATH), "audit.db")
    : path.join(here, "audit.db"));

const adb = new Database(auditPath);
adb.pragma("journal_mode = WAL");

adb.exec(`
  CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts INTEGER NOT NULL,
    actor TEXT NOT NULL,
    action TEXT NOT NULL,
    target TEXT NOT NULL DEFAULT '',
    detail TEXT NOT NULL DEFAULT '',
    ip TEXT NOT NULL DEFAULT '',
    prev_hash TEXT NOT NULL,
    hash TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS deleted_users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    original_id INTEGER NOT NULL,
    username TEXT NOT NULL,
    roles TEXT NOT NULL,
    created_at INTEGER,
    deleted_at INTEGER NOT NULL,
    deleted_by TEXT NOT NULL
  );
  CREATE TRIGGER IF NOT EXISTS audit_log_no_update BEFORE UPDATE ON audit_log
    BEGIN SELECT RAISE(ABORT, 'audit log is append-only'); END;
  CREATE TRIGGER IF NOT EXISTS audit_log_no_delete BEFORE DELETE ON audit_log
    BEGIN SELECT RAISE(ABORT, 'audit log is append-only'); END;
  CREATE TRIGGER IF NOT EXISTS deleted_users_no_update BEFORE UPDATE ON deleted_users
    BEGIN SELECT RAISE(ABORT, 'deleted_users is append-only'); END;
  CREATE TRIGGER IF NOT EXISTS deleted_users_no_delete BEFORE DELETE ON deleted_users
    BEGIN SELECT RAISE(ABORT, 'deleted_users is append-only'); END;
`);

const GENESIS = "0".repeat(64);
const digest = (prev, e) =>
  crypto
    .createHash("sha256")
    .update(JSON.stringify([prev, e.ts, e.actor, e.action, e.target, e.detail, e.ip]))
    .digest("hex");

const insertEvent = adb.prepare(
  `INSERT INTO audit_log (ts, actor, action, target, detail, ip, prev_hash, hash)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
);
const lastHash = adb.prepare("SELECT hash FROM audit_log ORDER BY id DESC LIMIT 1");

// Record one event. Never throws: a logging problem must not take the app down.
export function logEvent({ actor, action, target = "", detail = "", ip = "" }) {
  try {
    const e = {
      ts: Date.now(),
      actor: String(actor ?? "anonymous"),
      action,
      target: String(target ?? ""),
      detail: typeof detail === "string" ? detail : JSON.stringify(detail),
      ip: String(ip ?? ""),
    };
    adb.transaction(() => {
      const prev = lastHash.get()?.hash ?? GENESIS;
      insertEvent.run(e.ts, e.actor, e.action, e.target, e.detail, e.ip, prev, digest(prev, e));
    })();
  } catch (err) {
    console.error("audit log failed:", err.message);
  }
}

export function listEvents(limit = 100, offset = 0) {
  return adb
    .prepare("SELECT id, ts, actor, action, target, detail, ip, hash FROM audit_log ORDER BY id DESC LIMIT ? OFFSET ?")
    .all(limit, offset);
}

export function countEvents() {
  return adb.prepare("SELECT COUNT(*) AS c FROM audit_log").get().c;
}

// Walk the whole chain and recompute every hash.
export function verifyChain() {
  let prev = GENESIS;
  let checked = 0;
  for (const row of adb.prepare("SELECT * FROM audit_log ORDER BY id").iterate()) {
    if (row.prev_hash !== prev || row.hash !== digest(prev, row)) return { ok: false, checked, brokenAt: row.id };
    prev = row.hash;
    checked++;
  }
  return { ok: true, checked, brokenAt: null };
}

export function recordDeletedUser({ originalId, username, roles, createdAt, deletedBy }) {
  adb
    .prepare(
      `INSERT INTO deleted_users (original_id, username, roles, created_at, deleted_at, deleted_by)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(originalId, username, roles.join(","), createdAt ?? null, Date.now(), deletedBy);
}

export function listDeletedUsers() {
  return adb
    .prepare("SELECT id, original_id, username, roles, created_at, deleted_at, deleted_by FROM deleted_users ORDER BY id DESC")
    .all()
    .map((r) => ({ ...r, roles: r.roles ? r.roles.split(",") : [] }));
}

// Only used by tests (to release the file before deleting it)
export function closeAudit() {
  adb.close();
}
