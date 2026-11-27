import Database from "better-sqlite3";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// DB_PATH lets the tests use a throwaway database instead of your real auth.db
const db = new Database(process.env.DB_PATH || path.join(__dirname, "auth.db"));

// Security: WAL mode for concurrency, foreign keys on
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    totp_secret_enc TEXT,
    totp_enabled INTEGER NOT NULL DEFAULT 0,
    failed_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until INTEGER,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS roles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL
  );

  CREATE TABLE IF NOT EXISTS user_roles (
    user_id INTEGER NOT NULL,
    role_id INTEGER NOT NULL,
    PRIMARY KEY (user_id, role_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS pending_2fa (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  -- One-time recovery codes for when the authenticator app is lost.
  -- Only a keyed hash is stored, never the code itself.
  CREATE TABLE IF NOT EXISTS backup_codes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    code_hash TEXT NOT NULL,
    used_at INTEGER,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_backup_codes_user ON backup_codes(user_id);
`);

// ---- Migrations: add new columns to databases created by older versions ----
// CREATE TABLE IF NOT EXISTS never changes an existing table, so new columns
// must be added with ALTER TABLE, and only if they are missing.
const hasColumn = (table, col) =>
  db.pragma(`table_info(${table})`).some((c) => c.name === col);

// how many wrong 2FA codes were tried against one pending login
if (!hasColumn("pending_2fa", "attempts"))
  db.exec("ALTER TABLE pending_2fa ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0");

// the last TOTP time step accepted for a user (blocks code replay)
if (!hasColumn("users", "totp_last_step"))
  db.exec("ALTER TABLE users ADD COLUMN totp_last_step INTEGER NOT NULL DEFAULT 0");

// One-time upgrade: sessions and pending logins used to be stored as raw tokens.
// They are now stored hashed, so every old row is useless AND would leave
// plaintext tokens lying in the file. Wipe them once (users just sign in again).
// PRAGMA user_version is a number SQLite keeps inside the database file.
if (db.pragma("user_version", { simple: true }) < 1) {
  db.exec("DELETE FROM sessions; DELETE FROM pending_2fa;");
  db.pragma("user_version = 1");
}

// Seed roles once
const roleCount = db.prepare("SELECT COUNT(*) as c FROM roles").get().c;
if (roleCount === 0) {
  const insert = db.prepare("INSERT INTO roles (name) VALUES (?)");
  ["inputer", "admin", "administrator", "manager"].forEach((r) =>
    insert.run(r)
  );
}

export default db;