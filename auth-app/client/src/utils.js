import { useState } from "react";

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

// ---------- Added for the admin features ----------

// "12 Oct 2026, 14:03"
export const fmtTime = (ts) =>
  ts ? new Date(ts).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "-";

// A success banner + an error banner that replace each other, as one small hook.
export function useNotice() {
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  return {
    msg,
    error,
    ok: (text) => (setError(""), setMsg(text)),
    fail: (text) => (setMsg(""), setError(text)),
    clear: () => (setMsg(""), setError("")),
  };
}

// Save text or a Blob as a file download in the browser
export function saveFile(content, filename, type = "text/plain") {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// Download a file from the API (it needs the login cookie, so a plain link won't do)
export async function downloadFromApi(api, url, fallbackName) {
  const res = await api.get(url, { responseType: "blob" });
  const name = /filename="([^"]+)"/.exec(res.headers["content-disposition"] || "")?.[1] || fallbackName;
  saveFile(res.data, name);
}

// A value for a CSV cell
export const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
