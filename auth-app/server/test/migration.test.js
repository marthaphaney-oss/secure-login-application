// migration.test.js — upgrading an OLD database must not lose users.
//
// We build a database the way the first version of the app made it (no
// attempts / totp_last_step columns, a plain-text session row), start the
// current server on it, and check the upgrade did the right things.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import Database from "better-sqlite3";
import { PASSWORD, TEST_ENV, makeClient, removeDir, startServer } from "./support/harness.js";

let srv, dir;

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "auth-migrate-"));
  const dbPath = path.join(dir, "old.db");

  // Make a real password hash with the app's own code (on a scratch database)
  Object.assign(process.env, TEST_ENV, { DB_PATH: path.join(dir, "scratch.db") });
  const { hashPassword } = await import("../auth.js");
  const hash = await hashPassword(PASSWORD);

  // The OLD schema: no new columns, no backup_codes table
  const old = new Database(dbPath);
  old.exec(`
    CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL, totp_secret_enc TEXT, totp_enabled INTEGER NOT NULL DEFAULT 0,
      failed_attempts INTEGER NOT NULL DEFAULT 0, locked_until INTEGER, created_at INTEGER NOT NULL);
    CREATE TABLE roles (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL);
    CREATE TABLE user_roles (user_id INTEGER NOT NULL, role_id INTEGER NOT NULL, PRIMARY KEY (user_id, role_id));
    CREATE TABLE sessions (id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
    CREATE TABLE pending_2fa (id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
    INSERT INTO roles (name) VALUES ('inputer'), ('admin'), ('administrator'), ('manager');
  `);
  old.prepare("INSERT INTO users (username, password_hash, created_at) VALUES ('legacy', ?, ?)").run(hash, Date.now());
  old.prepare("INSERT INTO user_roles VALUES (1, 1)").run();
  old.prepare("INSERT INTO sessions VALUES ('plain-text-token', 1, ?, ?)").run(Date.now(), Date.now() + 1e7);
  old.close();

  srv = await startServer({ dbPath });
});

after(async () => {
  await srv?.stop();
  removeDir(dir);
});

describe("upgrading an old database", () => {
  it("adds the new columns and tables", () => {
    const db = new Database(srv.dbPath, { readonly: true });
    const cols = (t) => db.pragma(`table_info(${t})`).map((c) => c.name);
    assert.ok(cols("users").includes("totp_last_step"));
    assert.ok(cols("pending_2fa").includes("attempts"));
    assert.ok(cols("backup_codes").includes("code_hash"));
    db.close();
  });

  it("wipes old plain-text sessions once and records the version", async () => {
    const db = new Database(srv.dbPath, { readonly: true });
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM sessions WHERE id = 'plain-text-token'").get().c, 0);
    assert.equal(db.pragma("user_version", { simple: true }), 1);
    db.close();

    const c = makeClient(srv.url);
    c.setCookie("plain-text-token"); // the old cookie no longer works
    assert.equal((await c.get("/me")).status, 401);
  });

  it("the legacy user can still sign in with their old password", async () => {
    const c = makeClient(srv.url);
    const r = await c.post("/login", { username: "legacy", password: PASSWORD });
    assert.equal(r.status, 200);
    assert.deepEqual((await c.get("/me")).data.roles, ["inputer"]);
  });
});
