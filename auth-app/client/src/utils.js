// utils.js — small helpers shared by several pages.

// Pull a readable message out of a failed request
export const errMsg = (err, fallback) => err.response?.data?.error || fallback;

// NOTE: the code inputs have no maxLength on purpose. The browser would trim a
// pasted "123 456" or "K7F2M-9QXTD" BEFORE our cleaning runs and drop real
// characters. These helpers do the trimming instead.

// Authenticator code box: digits only, max 6 (so "123 456" pastes cleanly)
export const digitsOnly = (value) => value.replace(/\D/g, "").slice(0, 6);

// Backup codes look like K7F2M-9QXTD. Keep letters/digits, uppercase, max 10.
export const cleanBackup = (value) =>
  value.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 10);

// One box that accepts either kind of code. 6 digits = authenticator code,
// anything else = backup code. Returns what the server expects.
export const buildFactor = (raw) => {
  const digits = raw.replace(/\s/g, "");
  return /^\d{6}$/.test(digits) ? { token: digits } : { backupCode: raw.trim() };
};
