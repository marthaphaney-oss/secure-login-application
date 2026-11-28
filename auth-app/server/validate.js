// validate.js — check untrusted input BEFORE it reaches the database or crypto.
// Each function returns a clean value or throws HttpError(400).
import { HttpError } from "./http.js";

const bad = (msg) => new HttpError(400, msg);

// Letters, numbers and . _ - only; 3–32 chars.
export function username(value) {
  if (typeof value !== "string") throw bad("username must be a string");
  const v = value.trim();
  if (!/^[A-Za-z0-9._-]{3,32}$/.test(v))
    throw bad("username must be 3-32 characters: letters, numbers, . _ -");
  return v;
}

// For login: be lenient so older accounts that predate the rules can still sign in.
export function loginUsername(value) {
  if (typeof value !== "string" || value.length === 0 || value.length > 64)
    throw bad("username and password required");
  return value;
}

// For registration / creating users (enforces the rules).
export function newPassword(value) {
  if (typeof value !== "string") throw bad("password must be a string");
  if (value.length < 8) throw bad("password must be at least 8 characters");
  if (value.length > 128) throw bad("password must be at most 128 characters");
  return value;
}

// For login (don't reveal the rules; just make sure it's a sane string).
export function loginPassword(value) {
  if (typeof value !== "string" || value.length === 0 || value.length > 128)
    throw bad("username and password required");
  return value;
}

// 6-digit authenticator code. Accepts "123 456" and strips the space.
export function totpCode(value) {
  if (typeof value !== "string") throw bad("code must be 6 digits");
  const v = value.replace(/\s/g, "");
  if (!/^\d{6}$/.test(v)) throw bad("code must be 6 digits");
  return v;
}

// An id taken from the URL (e.g. /users/12). URL params are always strings,
// so we check it is a positive whole number and convert it to a real Number.
export function userId(value) {
  if (typeof value !== "string" || !/^\d{1,9}$/.test(value))
    throw bad("invalid user id");
  const n = Number(value);
  if (n < 1) throw bad("invalid user id");
  return n;
}

// The 64-hex-character id we hand out for the pending 2FA step.
export function pendingId(value) {
  if (typeof value !== "string" || !/^[a-f0-9]{64}$/.test(value))
    throw bad("invalid pendingId");
  return value;
}

// Make sure req.body is a plain object before we read fields from it.
export function body(req) {
  const b = req.body;
  if (!b || typeof b !== "object" || Array.isArray(b))
    throw bad("JSON body required");
  return b;
}

// A backup code like "K7F2M-9QXTD". Accepts lowercase, spaces or no dash.
// Returns the normalized form (UPPERCASE, no dash/space) that we hash.
export function backupCode(value) {
  if (typeof value !== "string") throw bad("invalid backup code");
  const n = value.replace(/[\s-]/g, "").toUpperCase();
  if (!/^[A-Z2-9]{10}$/.test(n)) throw bad("invalid backup code");
  return n;
}

// The second factor can be an authenticator code OR a backup code.
// Returns { token } or { backupCode }.
export function secondFactor(b) {
  if (b.backupCode !== undefined) return { backupCode: backupCode(b.backupCode) };
  if (b.token !== undefined) return { token: totpCode(b.token) };
  throw bad("code or backupCode required");
}

// ---------- Added for the admin features ----------

// A whole number within limits. Accepts 5 or "5" (forms send strings).
export function int(value, name, min, max) {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (!Number.isInteger(n) || n < min || n > max)
    throw bad(`${name} must be a whole number from ${min} to ${max}`);
  return n;
}

// An id from the URL or body (records, backups, keys)
export function numId(value, name = "id") {
  const s = typeof value === "number" ? String(value) : value;
  if (typeof s !== "string" || !/^\d{1,9}$/.test(s) || Number(s) < 1) throw bad(`invalid ${name}`);
  return Number(s);
}

// A list of role names, each one known, no duplicates, at least one.
export function roleNames(value, allowed) {
  if (!Array.isArray(value) || value.length === 0 || value.length > allowed.length)
    throw bad("roles must be a non-empty list");
  for (const r of value) if (typeof r !== "string" || !allowed.includes(r)) throw bad(`unknown role: ${String(r).slice(0, 30)}`);
  if (new Set(value).size !== value.length) throw bad("roles contains duplicates");
  return value;
}

// A record entered by a user
export function recordInput(b) {
  if (typeof b.title !== "string" || b.title.trim().length < 1 || b.title.trim().length > 100)
    throw bad("title must be 1-100 characters");
  const text = b.body ?? "";
  if (typeof text !== "string" || text.length > 2000) throw bad("body must be at most 2000 characters");
  return { title: b.title.trim(), body: text };
}
