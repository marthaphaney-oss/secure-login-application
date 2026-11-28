// settings.js — system settings the administrator can change.
// They live in the database (so a backup can capture them and a restore can
// bring them back) and every setting has limits so nobody can set nonsense.
import db from "./db.js";
import { HttpError } from "./http.js";
import * as v from "./validate.js";

export const DEFINITIONS = {
  backup_interval_minutes: { def: 1440, min: 0, max: 10080, label: "Automatic backup every (minutes, 0 = off)" },
  backup_keep: { def: 10, min: 1, max: 50, label: "Backups to keep" },
  max_failed_logins: { def: 5, min: 3, max: 10, label: "Wrong passwords before lockout" },
  lock_minutes: { def: 15, min: 1, max: 1440, label: "Lockout length (minutes)" },
};

export function getSettings() {
  const out = Object.fromEntries(Object.entries(DEFINITIONS).map(([k, d]) => [k, d.def]));
  for (const row of db.prepare("SELECT key, value FROM settings").all()) {
    if (row.key in DEFINITIONS) out[row.key] = Number(row.value);
  }
  return out;
}

// Check input and return only valid, known keys. Throws 400 otherwise.
export function validateSettings(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new HttpError(400, "settings must be an object");
  const clean = {};
  for (const [key, value] of Object.entries(input)) {
    const d = DEFINITIONS[key];
    if (!d) throw new HttpError(400, `unknown setting: ${key.slice(0, 40)}`);
    clean[key] = v.int(value, key, d.min, d.max);
  }
  return clean;
}

export function saveSettings(clean) {
  const up = db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value");
  db.transaction(() => {
    for (const [k, val] of Object.entries(clean)) up.run(k, String(val));
  })();
}
