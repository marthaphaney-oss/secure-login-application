// adminRoutes.js — everything under /api/admin. ADMINISTRATOR role only.
// (These are the controls of the Admin Dashboard: reports, audit trail,
// settings, backup/restore and role management.)
import crypto from "node:crypto";
import argon2 from "argon2";
import express from "express";
import db from "./db.js";
import { getRoles, setRoles } from "./admin.js";
import { countEvents, listDeletedUsers, listEvents, logEvent, verifyChain } from "./audit.js";
import { createBackup, getBackup, listBackups, restoreConfig } from "./backup.js";
import { isProd } from "./config.js";
import { HttpError, asyncHandler } from "./http.js";
import { authenticate, hasRole } from "./middleware.js";
import { encryptFor } from "./pgp.js";
import { DEFINITIONS, getSettings, saveSettings, validateSettings } from "./settings.js";
import * as v from "./validate.js";

const router = express.Router();
router.use(authenticate, hasRole("administrator"));

const note = (req, action, target = "", detail = "") =>
  logEvent({ actor: req.user.username, action, target, detail, ip: req.ip });

const PEPPER = process.env.PEPPER;
const pepperFingerprint = () => crypto.createHash("sha256").update(PEPPER).digest("hex").slice(0, 16);
// The pepper is a SECRET. Showing it is only for the class demo and must be
// switched on deliberately (SHOW_PEPPER=true in the server's settings).
const showPepper = () => process.env.SHOW_PEPPER === "true";

// "$argon2id$v=19$m=65536,t=3,p=4$<salt>$<hash>"  ->  its readable parts
function parseArgon(encoded) {
  const [, algorithm, version, params, salt, hash] = encoded.split("$");
  return { algorithm, version, params, salt, hash };
}

// ---------- Current state of the system ----------
router.get(
  "/status",
  asyncHandler(async (_req, res) => {
    const roleCounts = db
      .prepare(
        `SELECT r.name, COUNT(ur.user_id) AS users FROM roles r
         LEFT JOIN user_roles ur ON ur.role_id = r.id GROUP BY r.id ORDER BY r.id`
      )
      .all();
    const lastBackup = db.prepare("SELECT id, created_at, created_by, trigger FROM backups ORDER BY id DESC LIMIT 1").get() ?? null;
    res.json({
      serverTime: Date.now(),
      uptimeSeconds: Math.round(process.uptime()),
      environment: isProd ? "production" : "development",
      users: db.prepare("SELECT COUNT(*) AS c FROM users").get().c,
      usersWith2FA: db.prepare("SELECT COUNT(*) AS c FROM users WHERE totp_enabled = 1").get().c,
      roleCounts,
      records: db.prepare("SELECT COUNT(*) AS c FROM records").get().c,
      backups: db.prepare("SELECT COUNT(*) AS c FROM backups").get().c,
      lastBackup,
      publicKeys: db.prepare("SELECT COUNT(*) AS c FROM pgp_keys").get().c,
      auditEvents: countEvents(),
      auditChain: verifyChain(),
      settings: getSettings(),
    });
  })
);

// ---------- Reports: users, hash, salt, pepper ----------
router.get(
  "/reports/users",
  asyncHandler(async (req, res) => {
    const users = db
      .prepare("SELECT id, username, password_hash, totp_enabled, created_at FROM users ORDER BY id")
      .all()
      .map((u) => {
        const p = parseArgon(u.password_hash);
        return {
          id: u.id,
          username: u.username,
          roles: getRoles(u.id),
          twoFactor: !!u.totp_enabled,
          createdAt: u.created_at,
          algorithm: `${p.algorithm} (${p.params})`,
          salt: p.salt,
          hash: p.hash,
          storedValue: u.password_hash, // salt, settings and hash are all inside this one string
        };
      });
    note(req, "report_viewed", "users, hashes, salts");
    res.json({
      users,
      pepper: {
        method: "HMAC-SHA256(pepper, password), then Argon2id with a random salt",
        fingerprint: pepperFingerprint(),
        length: PEPPER.length,
        shown: showPepper(),
        value: showPepper() ? PEPPER : null,
      },
    });
  })
);

// A live demonstration for the report: hash one password twice
router.post(
  "/reports/hash-demo",
  asyncHandler(async (req, res) => {
    const password = v.loginPassword(v.body(req).password);
    const peppered = crypto.createHmac("sha256", PEPPER).update(password).digest("hex");
    const runs = [];
    for (let i = 0; i < 2; i++) {
      const encoded = await argon2.hash(peppered, { type: argon2.argon2id });
      const p = parseArgon(encoded);
      runs.push({ salt: p.salt, hash: p.hash });
    }
    note(req, "hash_demo", "", "demo only, password not stored");
    res.json({
      passwordLength: password.length,
      pepperFingerprint: pepperFingerprint(),
      pepperShown: showPepper(),
      pepper: showPepper() ? PEPPER : null,
      hmacOfPassword: peppered,
      runs,
      saltsDiffer: runs[0].salt !== runs[1].salt,
      hashesDiffer: runs[0].hash !== runs[1].hash,
    });
  })
);

// ---------- Audit trail ----------
router.get(
  "/audit",
  asyncHandler(async (req, res) => {
    const limit = req.query.limit === undefined ? 100 : v.int(req.query.limit, "limit", 1, 500);
    const offset = req.query.offset === undefined ? 0 : v.int(req.query.offset, "offset", 0, 1_000_000);
    res.json({ total: countEvents(), events: listEvents(limit, offset) });
  })
);
router.get("/audit/verify", asyncHandler(async (_req, res) => res.json(verifyChain())));
router.get("/deleted-users", asyncHandler(async (_req, res) => res.json(listDeletedUsers())));

// ---------- Settings ----------
router.get("/settings", asyncHandler(async (_req, res) => res.json({ values: getSettings(), definitions: DEFINITIONS })));
router.put(
  "/settings",
  asyncHandler(async (req, res) => {
    const clean = validateSettings(v.body(req));
    const before = getSettings();
    saveSettings(clean);
    const changes = Object.fromEntries(
      Object.entries(clean).filter(([k, val]) => before[k] !== val).map(([k, val]) => [k, `${before[k]} -> ${val}`])
    );
    note(req, "settings_changed", "", changes);
    res.json({ values: getSettings() });
  })
);

// ---------- Backups ----------
router.get("/backups", asyncHandler(async (_req, res) => res.json(listBackups())));

router.post(
  "/backups",
  asyncHandler(async (req, res) => {
    res.json(createBackup({ by: req.user.username, trigger: "manual", ip: req.ip }));
  })
);

// Download as plain JSON, or ?keyId=N to encrypt it to someone's PUBLIC PGP key
router.get(
  "/backups/:id/download",
  asyncHandler(async (req, res) => {
    const backup = getBackup(v.numId(req.params.id, "backup id"));
    let body = JSON.stringify(JSON.parse(backup.content), null, 2);
    let filename = `backup-${backup.id}.json`;
    let encryptedFor = null;
    if (req.query.keyId !== undefined) {
      const key = db.prepare("SELECT * FROM pgp_keys WHERE id = ?").get(v.numId(req.query.keyId, "key id"));
      if (!key) throw new HttpError(404, "Public key not found");
      body = await encryptFor(key.armored, body);
      filename += ".asc";
      encryptedFor = key.fingerprint;
    }
    note(req, "backup_downloaded", `backup #${backup.id}`, encryptedFor ? { encryptedFor } : "not encrypted");
    res.set({
      "Content-Type": "text/plain; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
    });
    res.send(body);
  })
);

// Restore the CONFIGURATION (settings + roles) from a stored backup or an uploaded file
router.post(
  "/restore",
  asyncHandler(async (req, res) => {
    const b = v.body(req);
    let content;
    if (b.backupId !== undefined) content = JSON.parse(getBackup(v.numId(b.backupId, "backup id")).content);
    else if (b.backup && typeof b.backup === "object") content = b.backup;
    else throw new HttpError(400, "Send backupId or backup");
    res.json(restoreConfig({ content, by: req.user.username, byUserId: req.user.id, ip: req.ip }));
  })
);

// ---------- Set user roles ----------
router.put(
  "/users/:id/roles",
  asyncHandler(async (req, res) => {
    const id = v.userId(req.params.id);
    const allowed = db.prepare("SELECT name FROM roles ORDER BY id").all().map((r) => r.name);
    const roles = v.roleNames(v.body(req).roles, allowed);
    if (id === req.user.id) throw new HttpError(400, "You cannot change your own roles");
    const target = db.prepare("SELECT id, username FROM users WHERE id = ?").get(id);
    if (!target) throw new HttpError(404, "User not found");
    const before = getRoles(id);
    setRoles(id, roles);
    note(req, "roles_changed", target.username, `${before.join(",")} -> ${getRoles(id).join(",")}`);
    res.json({ ok: true, roles: getRoles(id) });
  })
);

export default router;
