import argon2 from "argon2";
import crypto from "crypto";
import * as OTPAuth from "otpauth";
import db from "./db.js";

const PEPPER = process.env.PEPPER;
const TOTP_ENC_KEY = process.env.TOTP_ENC_KEY;

if (!PEPPER || PEPPER.length < 32)
  throw new Error("PEPPER must be set and >=32 chars");
if (!TOTP_ENC_KEY || TOTP_ENC_KEY.length < 32)
  throw new Error("TOTP_ENC_KEY must be set and >=32 chars");

// ---------- Password ----------
// 1. HMAC-SHA256 with pepper (defense in depth)
// 2. Argon2id (salt is auto-generated and embedded in the hash)
export async function hashPassword(plain) {
  const peppered = crypto
    .createHmac("sha256", PEPPER)
    .update(plain)
    .digest("hex");
  return argon2.hash(peppered, { type: argon2.argon2id });
}

export async function verifyPassword(plain, storedHash) {
  const peppered = crypto
    .createHmac("sha256", PEPPER)
    .update(plain)
    .digest("hex");
  try {
    return await argon2.verify(storedHash, peppered);
  } catch {
    return false;
  }
}

// ---------- TOTP secret encryption (AES-256-GCM) ----------
function deriveKey() {
  return crypto.createHash("sha256").update(TOTP_ENC_KEY).digest(); // 32 bytes
}

export function encryptSecret(secret) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", deriveKey(), iv);
  const enc = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString("base64");
}

export function decryptSecret(payload) {
  const buf = Buffer.from(payload, "base64");
  const iv = buf.subarray(0, 12);
  const tag = buf.subarray(12, 28);
  const enc = buf.subarray(28);
  const decipher = crypto.createDecipheriv("aes-256-gcm", deriveKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf8");
}

// ---------- TOTP ----------
export function newTotp(username) {
  const secret = new OTPAuth.Secret({ size: 20 });
  const totp = new OTPAuth.TOTP({
    issuer: "MyLocalApp",
    label: username,
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    secret,
  });
  return { totp, base32: secret.base32 };
}

// Returns the time step the code belongs to, or null if the code is wrong
// OR was already used (its step is not newer than lastStep).
// A TOTP "step" is a 30-second slot; the same code is valid for the whole slot
// (plus one slot either side), so without this check a code could be replayed.
export function verifyTotp(base32Secret, token, lastStep = 0) {
  const totp = new OTPAuth.TOTP({
    issuer: "MyLocalApp",
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(base32Secret),
  });
  const delta = totp.validate({ token, window: 1 });
  if (delta === null) return null;
  const step = totp.counter() + delta; // the slot the code actually matched
  return step > lastStep ? step : null;
}

// ---------- Backup codes ----------
// 32 characters with no look-alikes (no 0/O, 1/I). 10 characters = 50 bits.
const BACKUP_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generateBackupCodes(count = 10) {
  return Array.from({ length: count }, () => {
    const chars = Array.from(
      { length: 10 },
      () => BACKUP_ALPHABET[crypto.randomInt(BACKUP_ALPHABET.length)]
    ).join("");
    return `${chars.slice(0, 5)}-${chars.slice(5)}`; // e.g. K7F2M-9QXTD
  });
}

// Keyed hash (HMAC with the pepper). Input is the normalized code: UPPERCASE, no dash.
export function hashBackupCode(normalized) {
  return crypto.createHmac("sha256", PEPPER).update(normalized).digest("hex");
}

// ---------- Sessions ----------
// The browser holds the random token; the database holds only its SHA-256 hash.
// If someone steals auth.db they get hashes, which are useless as cookies.
// (A fast hash is fine here: the token is 256 random bits, not a human password.)
export function hashToken(token) {
  return crypto.createHash("sha256").update(String(token)).digest("hex");
}

export function createSession(userId, ttlMs) {
  const token = crypto.randomBytes(32).toString("hex"); // goes in the cookie
  const now = Date.now();
  db.prepare(
    "INSERT INTO sessions (id, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)"
  ).run(hashToken(token), userId, now, now + ttlMs); // stored as a hash
  return token;
}

export function getSession(token) {
  const row = db
    .prepare("SELECT * FROM sessions WHERE id = ? AND expires_at > ?")
    .get(hashToken(token), Date.now());
  return row || null;
}

export function destroySession(token) {
  db.prepare("DELETE FROM sessions WHERE id = ?").run(hashToken(token));
}

// ---------- Cleanup ----------
// Expired rows are ignored by the checks above, but they would pile up forever.
export function purgeExpired() {
  const now = Date.now();
  const sessions = db
    .prepare("DELETE FROM sessions WHERE expires_at <= ?")
    .run(now).changes;
  const pending = db
    .prepare("DELETE FROM pending_2fa WHERE expires_at <= ?")
    .run(now).changes;
  return { sessions, pending };
}

// Clean once at startup, then every hour.
export function startCleanup(intervalMs = 60 * 60 * 1000) {
  purgeExpired();
  const timer = setInterval(purgeExpired, intervalMs);
  timer.unref(); // don't keep the process alive just for this timer
  return timer;
}
