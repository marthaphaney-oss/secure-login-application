import express from "express";
import crypto from "crypto";
import QRCode from "qrcode";
import db from "./db.js";
import {
  hashPassword,
  verifyPassword,
  encryptSecret,
  decryptSecret,
  newTotp,
  verifyTotp,
  generateBackupCodes,
  hashBackupCode,
  hashToken,
  createSession,
  destroySession,
} from "./auth.js";
import { authenticate, hasRole } from "./middleware.js";
import { HttpError, asyncHandler } from "./http.js";
import * as v from "./validate.js";
import { SESSION_MS, sessionCookie, clearCookieOptions } from "./config.js";
import { logEvent, recordDeletedUser } from "./audit.js";
import { getSettings } from "./settings.js";
import { getRoles } from "./admin.js";

const router = express.Router();
// Lockout limits come from the settings table (administrator can change them)
const MAX_2FA_ATTEMPTS = 5; // wrong codes allowed per login attempt

// ---------- Helpers ----------

// Write to the audit trail as the signed-in user (or an explicit actor)
const note = (req, action, target = "", detail = "", actor) =>
  logEvent({ actor: actor ?? req.user?.username ?? "anonymous", action, target, detail, ip: req.ip });


// One place that creates a user + gives them the default role.
// A transaction means both inserts succeed together or neither happens,
// so we can never end up with a user who has no role.
async function createUser(username, password) {
  const hash = await hashPassword(password);
  const insert = db.transaction(() => {
    const info = db
      .prepare(
        "INSERT INTO users (username, password_hash, created_at) VALUES (?, ?, ?)"
      )
      .run(username, hash, Date.now());
    const role = db
      .prepare("SELECT id FROM roles WHERE name = ?")
      .get("inputer");
    db.prepare("INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)").run(
      info.lastInsertRowid,
      role.id
    );
    return info.lastInsertRowid;
  });
  return insert(); // a duplicate username throws -> errorHandler turns it into 409
}

function assertNotLocked(user) {
  if (user.locked_until && user.locked_until > Date.now())
    throw new HttpError(423, "Account locked. Try later.");
}

// Count one failed password attempt; lock the account after MAX_FAILED.
// Used by login AND by the 2FA management routes, so a stolen session
// can't be used to guess the password.
function recordFailedAttempt(user) {
  // If an old lock has expired, the slate is clean: start counting from 0.
  const lockExpired = user.locked_until && user.locked_until <= Date.now();
  const previous = lockExpired ? 0 : user.failed_attempts;
  const attempts = previous + 1;
  const { max_failed_logins, lock_minutes } = getSettings();
  const lock = attempts >= max_failed_logins ? Date.now() + lock_minutes * 60_000 : null;
  if (lock) logEvent({ actor: user.username, action: "account_locked", detail: { minutes: lock_minutes } });
  db.prepare(
    "UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?"
  ).run(attempts, lock, user.id);
}

// Check an authenticator code OR a backup code. Returns true/false.
// `factor` comes from v.secondFactor(): { token } or { backupCode }.
function checkSecondFactor(user, factor) {
  if (factor.backupCode) {
    const row = db
      .prepare(
        "SELECT id FROM backup_codes WHERE user_id = ? AND code_hash = ? AND used_at IS NULL"
      )
      .get(user.id, hashBackupCode(factor.backupCode));
    if (!row) return false;
    // "AND used_at IS NULL" again makes the claim atomic: one code, one use.
    const r = db
      .prepare(
        "UPDATE backup_codes SET used_at = ? WHERE id = ? AND used_at IS NULL"
      )
      .run(Date.now(), row.id);
    return r.changes === 1;
  }

  const secret = decryptSecret(user.totp_secret_enc);
  const step = verifyTotp(secret, factor.token, user.totp_last_step);
  if (step === null) return false;
  // Remember this step so the same code can never be used again.
  db.prepare("UPDATE users SET totp_last_step = ? WHERE id = ?").run(
    step,
    user.id
  );
  return true;
}

// Replace ALL of a user's backup codes with a fresh set. Returns the plain
// codes (shown to the user once; only hashes are stored).
function issueBackupCodes(userId) {
  const codes = generateBackupCodes(10);
  const insert = db.transaction(() => {
    db.prepare("DELETE FROM backup_codes WHERE user_id = ?").run(userId);
    const stmt = db.prepare(
      "INSERT INTO backup_codes (user_id, code_hash) VALUES (?, ?)"
    );
    for (const c of codes) stmt.run(userId, hashBackupCode(c.replace("-", "")));
  });
  insert();
  return codes;
}

// ---------- Register ----------
router.post(
  "/register",
  asyncHandler(async (req, res) => {
    const b = v.body(req);
    const username = v.username(b.username);
    const password = v.newPassword(b.password);

    const userId = await createUser(username, password);
    note(req, "register", username, "", username);
    res.json({ ok: true, userId });
  })
);

// ---------- Login step 1: password ----------
router.post(
  "/login",
  asyncHandler(async (req, res) => {
    const b = v.body(req);
    const username = v.loginUsername(b.username);
    const password = v.loginPassword(b.password);

    const user = db
      .prepare("SELECT * FROM users WHERE username = ?")
      .get(username);
    if (!user) {
      note(req, "login_failed", username, "unknown user", username);
      throw new HttpError(401, "Invalid credentials");
    }

    assertNotLocked(user);

    const ok = await verifyPassword(password, user.password_hash);
    if (!ok) {
      recordFailedAttempt(user);
      note(req, "login_failed", username, "wrong password", username);
      throw new HttpError(401, "Invalid credentials");
    }

    db.prepare(
      "UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = ?"
    ).run(user.id);

    // If 2FA enabled, issue pending token (no session yet)
    if (user.totp_enabled) {
      const pid = crypto.randomBytes(32).toString("hex");
      const now = Date.now();
      db.prepare(
        "INSERT INTO pending_2fa (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)"
      ).run(hashToken(pid), user.id, now, now + 5 * 60 * 1000); // stored hashed
      return res.json({ requires2FA: true, pendingId: pid });
    }

    // No 2FA — issue session directly
    const sid = createSession(user.id, SESSION_MS);
    res.cookie("sid", sid, sessionCookie);
    note(req, "login", user.username, "password", user.username);
    // The mobile app asks (X-Client: mobile) for the token in the body, since it keeps it itself
    res.json(req.get("x-client") === "mobile" ? { ok: true, token: sid } : { ok: true });
  })
);

// ---------- Login step 2: authenticator code OR backup code ----------
router.post(
  "/login/2fa",
  asyncHandler(async (req, res) => {
    const b = v.body(req);
    const pendingId = v.pendingId(b.pendingId);
    const pendingKey = hashToken(pendingId); // the DB only knows the hash
    const factor = v.secondFactor(b); // { token } or { backupCode }

    const pending = db
      .prepare("SELECT * FROM pending_2fa WHERE id = ? AND expires_at > ?")
      .get(pendingKey, Date.now());
    if (!pending) throw new HttpError(401, "Invalid or expired");

    const user = db
      .prepare("SELECT * FROM users WHERE id = ?")
      .get(pending.user_id);

    if (!checkSecondFactor(user, factor)) {
      note(req, "login_2fa_failed", user.username, "", user.username);
      // Wrong (or already-used) code: count it against THIS pending login.
      const attempts = pending.attempts + 1;
      if (attempts >= MAX_2FA_ATTEMPTS) {
        // Out of tries: destroy the pending login so it can't be guessed further.
        db.prepare("DELETE FROM pending_2fa WHERE id = ?").run(pendingKey);
        throw new HttpError(401, "Too many attempts. Please sign in again.");
      }
      db.prepare("UPDATE pending_2fa SET attempts = ? WHERE id = ?").run(
        attempts,
        pendingKey
      );
      throw new HttpError(401, "Invalid code");
    }

    db.prepare("DELETE FROM pending_2fa WHERE id = ?").run(pendingKey);
    const sid = createSession(user.id, SESSION_MS);
    res.cookie("sid", sid, sessionCookie);
    note(req, "login", user.username, factor.backupCode ? "2fa backup code" : "2fa code", user.username);
    res.json(req.get("x-client") === "mobile" ? { ok: true, token: sid } : { ok: true });
  })
);

// ---------- Setup 2FA (while logged in) ----------
router.post(
  "/2fa/setup",
  authenticate,
  asyncHandler(async (req, res) => {
    const user = db.prepare("SELECT * FROM users WHERE id = ?").get(req.user.id);
    if (user.totp_enabled) throw new HttpError(400, "2FA already enabled");

    const { totp, base32 } = newTotp(user.username);
    const enc = encryptSecret(base32);
    db.prepare("UPDATE users SET totp_secret_enc = ? WHERE id = ?").run(
      enc,
      user.id
    );

    // await means a QR failure now reaches errorHandler instead of hanging
    const qrDataUrl = await QRCode.toDataURL(totp.toString());
    res.json({ otpauth: totp.toString(), qrDataUrl });
  })
);

// Confirms setup. Returns the backup codes ONCE: the client must show them.
router.post(
  "/2fa/confirm",
  authenticate,
  asyncHandler(async (req, res) => {
    const token = v.totpCode(v.body(req).token);
    const user = db.prepare("SELECT * FROM users WHERE id = ?").get(req.user.id);
    if (user.totp_enabled) throw new HttpError(400, "2FA already enabled");
    if (!user.totp_secret_enc) throw new HttpError(400, "Start setup first");

    const secret = decryptSecret(user.totp_secret_enc);
    const step = verifyTotp(secret, token, user.totp_last_step);
    if (step === null) throw new HttpError(401, "Invalid code");

    // Enable 2FA and burn the code used to confirm it
    db.prepare(
      "UPDATE users SET totp_enabled = 1, totp_last_step = ? WHERE id = ?"
    ).run(step, user.id);

    note(req, "2fa_enabled", user.username);
    res.json({ ok: true, backupCodes: issueBackupCodes(user.id) });
  })
);

// ---------- Make a new set of backup codes (old ones stop working) ----------
// Needs the password AND a current second factor, so a stolen session alone
// can't harvest recovery codes.
router.post(
  "/2fa/backup-codes",
  authenticate,
  asyncHandler(async (req, res) => {
    const b = v.body(req);
    const password = v.loginPassword(b.password);
    const factor = v.secondFactor(b);

    const user = db.prepare("SELECT * FROM users WHERE id = ?").get(req.user.id);
    if (!user.totp_enabled) throw new HttpError(400, "2FA is not enabled");
    assertNotLocked(user);

    const ok =
      (await verifyPassword(password, user.password_hash)) &&
      checkSecondFactor(user, factor);
    if (!ok) {
      recordFailedAttempt(user);
      throw new HttpError(401, "Invalid password or code");
    }

    res.json({ ok: true, backupCodes: issueBackupCodes(user.id) });
  })
);

// ---------- Turn 2FA off ----------
router.post(
  "/2fa/disable",
  authenticate,
  asyncHandler(async (req, res) => {
    const b = v.body(req);
    const password = v.loginPassword(b.password);
    const factor = v.secondFactor(b);

    const user = db.prepare("SELECT * FROM users WHERE id = ?").get(req.user.id);
    if (!user.totp_enabled) throw new HttpError(400, "2FA is not enabled");
    assertNotLocked(user);

    const ok =
      (await verifyPassword(password, user.password_hash)) &&
      checkSecondFactor(user, factor);
    if (!ok) {
      recordFailedAttempt(user);
      throw new HttpError(401, "Invalid password or code");
    }

    const turnOff = db.transaction(() => {
      db.prepare(
        `UPDATE users
         SET totp_enabled = 0, totp_secret_enc = NULL, totp_last_step = 0
         WHERE id = ?`
      ).run(user.id);
      db.prepare("DELETE FROM backup_codes WHERE user_id = ?").run(user.id);
      // A security setting changed: end every OTHER session of this user.
      db.prepare("DELETE FROM sessions WHERE user_id = ? AND id != ?").run(
        user.id,
        hashToken(req.sessionToken) // sessions are stored hashed
      );
    });
    turnOff();
    note(req, "2fa_disabled", user.username);
    res.json({ ok: true });
  })
);

// ---------- Logout ----------
router.post(
  "/logout",
  authenticate,
  asyncHandler(async (req, res) => {
    if (req.sessionToken) destroySession(req.sessionToken);
    note(req, "logout", req.user.username);
    res.clearCookie("sid", clearCookieOptions);
    res.json({ ok: true });
  })
);

// ---------- Who am I ----------
router.get(
  "/me",
  authenticate,
  asyncHandler(async (req, res) => {
    const me = { ...req.user };
    if (me.totpEnabled) {
      // Lets the client warn "only 2 backup codes left"
      me.backupCodesRemaining = db
        .prepare(
          "SELECT COUNT(*) AS c FROM backup_codes WHERE user_id = ? AND used_at IS NULL"
        )
        .get(me.id).c;
    }
    res.json(me);
  })
);

// ---------- Role-protected demo endpoints ----------
// manager or administrator can add an inputer
router.post(
  "/users",
  authenticate,
  hasRole("manager", "administrator"),
  asyncHandler(async (req, res) => {
    const b = v.body(req);
    const username = v.username(b.username);
    const password = v.newPassword(b.password);

    const userId = await createUser(username, password);
    note(req, "user_created", username, "role inputer");
    res.json({ ok: true, userId });
  })
);

// admin or administrator can see all users
router.get(
  "/users",
  authenticate,
  hasRole("admin", "administrator"),
  asyncHandler(async (req, res) => {
    const users = db
      .prepare(
        `SELECT u.id, u.username, u.created_at, GROUP_CONCAT(r.name) as roles
         FROM users u
         LEFT JOIN user_roles ur ON u.id = ur.user_id
         LEFT JOIN roles r ON ur.role_id = r.id
         GROUP BY u.id`
      )
      .all()
      // GROUP_CONCAT gives "inputer,admin" (one string). Turn it into an array
      // so /users returns roles the same shape as /me does.
      .map((u) => ({ ...u, roles: u.roles ? u.roles.split(",") : [] }));
    res.json(users);
  })
);

// admin or administrator can delete an inputer
router.delete(
  "/users/:id",
  authenticate,
  hasRole("admin", "administrator"),
  asyncHandler(async (req, res) => {
    const id = v.userId(req.params.id);

    // 1. Never let someone delete the account they are using
    if (id === req.user.id)
      throw new HttpError(400, "You cannot delete your own account");

    // 2. Does the target exist?
    const target = db.prepare("SELECT id, username, created_at FROM users WHERE id = ?").get(id);
    if (!target) throw new HttpError(404, "User not found");

    // 3. Only plain inputers may be deleted (not admins or managers)
    const roles = db
      .prepare(
        `SELECT r.name FROM roles r
         JOIN user_roles ur ON ur.role_id = r.id
         WHERE ur.user_id = ?`
      )
      .all(id)
      .map((r) => r.name);
    if (roles.some((name) => name !== "inputer"))
      throw new HttpError(403, "Only inputer accounts can be deleted");

    // Write the audit trail FIRST (separate database): the evidence must exist
    // even if something goes wrong right after.
    recordDeletedUser({
      originalId: target.id,
      username: target.username,
      roles: getRoles(id),
      createdAt: target.created_at,
      deletedBy: req.user.username,
    });
    note(req, "user_deleted", target.username);

    // ON DELETE CASCADE removes their roles, sessions, pending 2FA and backup codes
    db.prepare("DELETE FROM users WHERE id = ?").run(id);
    res.json({ ok: true });
  })
);

export default router;
