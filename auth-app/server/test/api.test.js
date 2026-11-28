// api.test.js — tests for the whole HTTP API.
// Run with:  npm test
//
// How to read this file: each `it("...")` is one small story ("a user signs up,
// then ..."). `assert.equal(actual, expected)` fails the test if they differ.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import * as OTPAuth from "otpauth";
import { PASSWORD, TEST_ENV, makeClient, startServer } from "./support/harness.js";

let srv; // the running test server
let db; // direct access to the test server's database (to set things up / peek)
let auth; // the server's own auth.js (to read secrets and clean up)

before(async () => {
  srv = await startServer();
  // Open the SAME throwaway database from inside the test process.
  // (The env vars must be set before these modules load.)
  Object.assign(process.env, TEST_ENV, { DB_PATH: srv.dbPath });
  auth = await import("../auth.js");
  db = (await import("../db.js")).default;
});

after(async () => {
  db?.close(); // release the file first (Windows won't delete an open file)
  await srv.stop();
});

// ---------- tiny helpers so each test stays short ----------
let counter = 0;
const uniqueName = (prefix) => `${prefix}${++counter}`;
const sha256 = (text) => crypto.createHash("sha256").update(text).digest("hex");

// A brand-new account (not logged in yet)
async function registered(prefix = "user") {
  const username = uniqueName(prefix);
  const c = makeClient(srv.url);
  const r = await c.post("/register", { username, password: PASSWORD });
  assert.equal(r.status, 200);
  return { username, c };
}

// A new account that is logged in
async function loggedIn(prefix = "user") {
  const u = await registered(prefix);
  const r = await u.c.post("/login", { username: u.username, password: PASSWORD });
  assert.equal(r.status, 200);
  return u;
}

const giveRole = (username, role) =>
  db
    .prepare(
      `INSERT INTO user_roles (user_id, role_id)
       VALUES ((SELECT id FROM users WHERE username = ?), (SELECT id FROM roles WHERE name = ?))`
    )
    .run(username, role);

const userId = (username) =>
  db.prepare("SELECT id FROM users WHERE username = ?").get(username).id;

// The 6-digit code an authenticator app would show right now.
// By default we reset the "last used step" first, so tests can ask for a code
// as often as they like without waiting 30 seconds between them.
function totpFor(username, { reset = true } = {}) {
  if (reset)
    db.prepare("UPDATE users SET totp_last_step = 0 WHERE username = ?").run(username);
  const row = db
    .prepare("SELECT totp_secret_enc FROM users WHERE username = ?")
    .get(username);
  const secret = auth.decryptSecret(row.totp_secret_enc);
  return new OTPAuth.TOTP({
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(secret),
  }).generate();
}

// A logged-in user who has turned 2FA on. Also returns their backup codes.
async function withTwoFactor(prefix = "tfa") {
  const u = await loggedIn(prefix);
  await u.c.post("/2fa/setup");
  const confirm = await u.c.post("/2fa/confirm", { token: totpFor(u.username) });
  assert.equal(confirm.status, 200);
  u.backupCodes = confirm.data.backupCodes;
  return u;
}

// Step 1 of signing in to an account that has 2FA: returns a fresh client + pendingId
async function startTwoFactorLogin(username) {
  const c = makeClient(srv.url);
  const r = await c.post("/login", { username, password: PASSWORD });
  assert.equal(r.data.requires2FA, true);
  return { c, pendingId: r.data.pendingId };
}

// =====================================================================
describe("bad input never breaks the server", () => {
  it("login without a password returns 400 and the server keeps running", async () => {
    const c = makeClient(srv.url);
    const r = await c.post("/login", { username: "someone" });
    assert.equal(r.status, 400);
    assert.equal((await c.get("/me")).status, 401); // still answering requests
    assert.ok(srv.isAlive());
  });

  it("wrong types are rejected, not crashed on", async () => {
    const c = makeClient(srv.url);
    assert.equal((await c.post("/login", { username: ["x"], password: "x" })).status, 400);
    assert.equal((await c.post("/login", { username: "x", password: { a: 1 } })).status, 400);
    assert.equal((await c.post("/register", { username: "okname", password: 12345678 })).status, 400);
    assert.ok(srv.isAlive());
  });

  it("broken JSON returns 400", async () => {
    const c = makeClient(srv.url);
    const r = await c.post("/login", "{not json");
    assert.equal(r.status, 400);
    assert.equal(r.data.error, "Invalid JSON");
  });

  it("an oversized body returns 413", async () => {
    const c = makeClient(srv.url);
    const r = await c.post("/login", { username: "a".repeat(20000) });
    assert.equal(r.status, 413);
  });

  it("an unknown route returns 404", async () => {
    assert.equal((await makeClient(srv.url).get("/nope")).status, 404);
  });
});

// =====================================================================
describe("registration", () => {
  it("creates an account with the default 'inputer' role", async () => {
    const u = await loggedIn("reg");
    const me = await u.c.get("/me");
    assert.deepEqual(me.data.roles, ["inputer"]);
    assert.equal(me.data.username, u.username);
  });

  it("refuses a duplicate username (409)", async () => {
    const u = await registered("dup");
    const again = await makeClient(srv.url).post("/register", {
      username: u.username,
      password: PASSWORD,
    });
    assert.equal(again.status, 409);
  });

  it("refuses short passwords and odd usernames (400)", async () => {
    const c = makeClient(srv.url);
    assert.equal((await c.post("/register", { username: "shortpw", password: "abc" })).status, 400);
    assert.equal((await c.post("/register", { username: "no spaces!", password: PASSWORD })).status, 400);
    assert.equal((await c.post("/register", { username: "ab", password: PASSWORD })).status, 400);
  });
});

// =====================================================================
describe("signing in and sessions", () => {
  it("a wrong password gives 401 and no cookie", async () => {
    const u = await registered("wrongpw");
    const r = await u.c.post("/login", { username: u.username, password: "not-the-password" });
    assert.equal(r.status, 401);
    assert.equal(u.c.cookie(), null);
  });

  it("/me never leaks the password hash or 2FA secret", async () => {
    const u = await loggedIn("leak");
    const me = await u.c.get("/me");
    assert.deepEqual(Object.keys(me.data).sort(), ["id", "roles", "totpEnabled", "username"]);
  });

  it("the database stores only a hash of the session cookie", async () => {
    const u = await loggedIn("hashed");
    const cookie = u.c.cookie();
    const row = db.prepare("SELECT id FROM sessions WHERE user_id = ?").get(userId(u.username));
    assert.notEqual(row.id, cookie);
    assert.equal(row.id, sha256(cookie));
  });

  it("a stolen database row is useless as a cookie", async () => {
    const u = await loggedIn("stolen");
    const row = db.prepare("SELECT id FROM sessions WHERE user_id = ?").get(userId(u.username));
    const thief = makeClient(srv.url);
    thief.setCookie(row.id); // what someone with a copy of auth.db would have
    assert.equal((await thief.get("/me")).status, 401);
  });

  it("logging out kills the session on the server, not just in the browser", async () => {
    const u = await loggedIn("logout");
    const oldCookie = u.c.cookie();
    assert.equal((await u.c.post("/logout")).status, 200);
    u.c.setCookie(oldCookie); // pretend someone kept a copy of the cookie
    assert.equal((await u.c.get("/me")).status, 401);
  });

  it("expired sessions are ignored and cleaned up", async () => {
    const u = await loggedIn("expire");
    const id = userId(u.username);
    db.prepare("UPDATE sessions SET expires_at = ? WHERE user_id = ?").run(Date.now() - 1000, id);
    assert.equal((await u.c.get("/me")).status, 401);

    db.prepare("INSERT INTO pending_2fa (id, user_id, created_at, expires_at) VALUES (?, ?, 1, ?)")
      .run("expired-pending", id, Date.now() - 1000);
    const purged = auth.purgeExpired();
    assert.ok(purged.sessions >= 1 && purged.pending >= 1);
    assert.equal(db.prepare("SELECT COUNT(*) AS c FROM sessions WHERE user_id = ?").get(id).c, 0);
  });
});

// =====================================================================
describe("account lockout", () => {
  it("locks after 5 wrong passwords, and ONE wrong guess after the lock expires does not re-lock", async () => {
    const u = await registered("lock");
    const wrong = () => u.c.post("/login", { username: u.username, password: "wrong-password" });

    for (let i = 0; i < 5; i++) assert.equal((await wrong()).status, 401);

    // Locked: even the CORRECT password is refused
    const locked = await u.c.post("/login", { username: u.username, password: PASSWORD });
    assert.equal(locked.status, 423);

    // Time passes: the lock expires
    db.prepare("UPDATE users SET locked_until = ? WHERE id = ?").run(Date.now() - 1000, userId(u.username));

    // Regression test for an old bug: this used to lock the account again at once
    assert.equal((await wrong()).status, 401);
    const counter = db.prepare("SELECT failed_attempts FROM users WHERE id = ?").get(userId(u.username));
    assert.equal(counter.failed_attempts, 1);

    // ...and the right password works again
    assert.equal((await u.c.post("/login", { username: u.username, password: PASSWORD })).status, 200);
  });
});

// =====================================================================
describe("roles and permissions", () => {
  it("nobody can use admin routes without logging in (401)", async () => {
    const c = makeClient(srv.url);
    assert.equal((await c.get("/users")).status, 401);
    assert.equal((await c.post("/users", { username: "xxx", password: PASSWORD })).status, 401);
    assert.equal((await c.delete("/users/1")).status, 401);
  });

  it("a plain inputer is forbidden (403) on every admin route", async () => {
    const u = await loggedIn("plain");
    assert.equal((await u.c.get("/users")).status, 403);
    assert.equal((await u.c.post("/users", { username: "xxxx", password: PASSWORD })).status, 403);
    assert.equal((await u.c.delete("/users/1")).status, 403);
  });

  it("'admin' can list users but not add them", async () => {
    const a = await loggedIn("adm");
    giveRole(a.username, "admin");
    const list = await a.c.get("/users");
    assert.equal(list.status, 200);
    assert.ok(list.data.every((u) => Array.isArray(u.roles)), "roles come back as arrays");
    assert.equal((await a.c.post("/users", { username: uniqueName("nope"), password: PASSWORD })).status, 403);
  });

  it("'manager' can add an inputer but not list users", async () => {
    const m = await loggedIn("mgr");
    giveRole(m.username, "manager");
    const name = uniqueName("added");
    const add = await m.c.post("/users", { username: name, password: PASSWORD });
    assert.equal(add.status, 200);
    assert.equal((await m.c.get("/users")).status, 403);
    // the new user can really sign in, and is an inputer
    const newcomer = makeClient(srv.url);
    assert.equal((await newcomer.post("/login", { username: name, password: PASSWORD })).status, 200);
    assert.deepEqual((await newcomer.get("/me")).data.roles, ["inputer"]);
  });

  it("adding a user that already exists is a clean 409, not a crash", async () => {
    const m = await loggedIn("mgr2");
    giveRole(m.username, "manager");
    const name = uniqueName("twice");
    assert.equal((await m.c.post("/users", { username: name, password: PASSWORD })).status, 200);
    assert.equal((await m.c.post("/users", { username: name, password: PASSWORD })).status, 409);
    assert.ok(srv.isAlive());
  });

  describe("deleting users", () => {
    it("an administrator can delete an inputer, who then cannot sign in", async () => {
      const boss = await loggedIn("boss");
      giveRole(boss.username, "administrator");
      const victim = await registered("victim");
      const del = await boss.c.delete(`/users/${userId(victim.username)}`);
      assert.equal(del.status, 200);
      const login = await victim.c.post("/login", { username: victim.username, password: PASSWORD });
      assert.equal(login.status, 401);
    });

    it("the rules: no self-delete, no deleting managers, unknown id, bad id", async () => {
      const boss = await loggedIn("boss");
      giveRole(boss.username, "administrator");
      const mgr = await registered("mgrvictim");
      giveRole(mgr.username, "manager");

      assert.equal((await boss.c.delete(`/users/${userId(boss.username)}`)).status, 400); // yourself
      assert.equal((await boss.c.delete(`/users/${userId(mgr.username)}`)).status, 403); // not an inputer
      assert.equal((await boss.c.delete("/users/999999")).status, 404);
      assert.equal((await boss.c.delete("/users/abc")).status, 400);
      assert.equal((await boss.c.delete("/users/0")).status, 400);
    });
  });
});

// =====================================================================
describe("two-factor authentication", () => {
  it("turning it on returns 10 backup codes, stored only as hashes", async () => {
    const u = await withTwoFactor("tfa-on");
    assert.equal(u.backupCodes.length, 10);
    for (const code of u.backupCodes) assert.match(code, /^[A-Z2-9]{5}-[A-Z2-9]{5}$/);

    const me = await u.c.get("/me");
    assert.equal(me.data.totpEnabled, true);
    assert.equal(me.data.backupCodesRemaining, 10);

    const stored = db.prepare("SELECT code_hash FROM backup_codes WHERE user_id = ?").all(userId(u.username));
    assert.equal(stored.length, 10);
    for (const row of stored) assert.ok(!u.backupCodes.includes(row.code_hash));

    // setting it up twice is refused
    assert.equal((await u.c.post("/2fa/confirm", { token: totpFor(u.username) })).status, 400);
  });

  it("signing in then needs a second step, and no session exists until it passes", async () => {
    const u = await withTwoFactor("tfa-step");
    const { c, pendingId } = await startTwoFactorLogin(u.username);
    assert.equal(c.cookie(), null);
    assert.equal((await c.get("/me")).status, 401);
    // the pending id is stored hashed too
    assert.equal(db.prepare("SELECT 1 FROM pending_2fa WHERE id = ?").get(pendingId), undefined);
    assert.ok(db.prepare("SELECT 1 FROM pending_2fa WHERE id = ?").get(sha256(pendingId)));
  });

  it("a correct code signs you in, and the same code cannot be used twice", async () => {
    const u = await withTwoFactor("tfa-code");
    const code = totpFor(u.username);

    const first = await startTwoFactorLogin(u.username);
    assert.equal((await first.c.post("/login/2fa", { pendingId: first.pendingId, token: code })).status, 200);
    assert.equal((await first.c.get("/me")).status, 200);

    const replay = await startTwoFactorLogin(u.username);
    const r = await replay.c.post("/login/2fa", { pendingId: replay.pendingId, token: code });
    assert.equal(r.status, 401);
  });

  it("the code used to turn 2FA on cannot be reused to sign in", async () => {
    const u = await loggedIn("tfa-burn");
    await u.c.post("/2fa/setup");
    const code = totpFor(u.username);
    assert.equal((await u.c.post("/2fa/confirm", { token: code })).status, 200);
    const login = await startTwoFactorLogin(u.username);
    assert.equal((await login.c.post("/login/2fa", { pendingId: login.pendingId, token: code })).status, 401);
  });

  it("5 wrong codes destroy that sign-in attempt, even for the right code afterwards", async () => {
    const u = await withTwoFactor("tfa-guess");
    const { c, pendingId } = await startTwoFactorLogin(u.username);
    const guess = (token) => c.post("/login/2fa", { pendingId, token });

    for (let i = 0; i < 4; i++) {
      const r = await guess("000000");
      assert.equal(r.status, 401);
      assert.equal(r.data.error, "Invalid code");
    }
    const fifth = await guess("000000");
    assert.match(fifth.data.error, /Too many attempts/);

    const after = await guess(totpFor(u.username));
    assert.equal(after.status, 401);
    assert.equal(after.data.error, "Invalid or expired");
  });

  describe("backup codes", () => {
    it("a backup code signs you in once; the count drops; the same code then fails", async () => {
      const u = await withTwoFactor("bk-once");
      const [code] = u.backupCodes;

      const a = await startTwoFactorLogin(u.username);
      assert.equal((await a.c.post("/login/2fa", { pendingId: a.pendingId, backupCode: code })).status, 200);
      assert.equal((await a.c.get("/me")).data.backupCodesRemaining, 9);

      const b = await startTwoFactorLogin(u.username);
      assert.equal((await b.c.post("/login/2fa", { pendingId: b.pendingId, backupCode: code })).status, 401);
    });

    it("lowercase and a missing dash are accepted", async () => {
      const u = await withTwoFactor("bk-format");
      const typed = u.backupCodes[1].toLowerCase().replace("-", "");
      const a = await startTwoFactorLogin(u.username);
      assert.equal((await a.c.post("/login/2fa", { pendingId: a.pendingId, backupCode: typed })).status, 200);
    });

    it("garbage or a missing code is a 400", async () => {
      const u = await withTwoFactor("bk-bad");
      const a = await startTwoFactorLogin(u.username);
      assert.equal((await a.c.post("/login/2fa", { pendingId: a.pendingId, backupCode: "nope" })).status, 400);
      assert.equal((await a.c.post("/login/2fa", { pendingId: a.pendingId })).status, 400);
    });

    it("replacing them needs the password, and kills the old set", async () => {
      const u = await withTwoFactor("bk-regen");
      const [oldCode, spare] = u.backupCodes;

      const wrong = await u.c.post("/2fa/backup-codes", { password: "wrong-password", backupCode: spare });
      assert.equal(wrong.status, 401);

      const ok = await u.c.post("/2fa/backup-codes", { password: PASSWORD, backupCode: spare });
      assert.equal(ok.status, 200);
      assert.equal(ok.data.backupCodes.length, 10);

      const old = await startTwoFactorLogin(u.username);
      assert.equal((await old.c.post("/login/2fa", { pendingId: old.pendingId, backupCode: oldCode })).status, 401);
      const fresh = await startTwoFactorLogin(u.username);
      const newCode = ok.data.backupCodes[0];
      assert.equal((await fresh.c.post("/login/2fa", { pendingId: fresh.pendingId, backupCode: newCode })).status, 200);
    });
  });

  describe("turning 2FA off", () => {
    it("needs the password and a code; removes the secret and codes; signs out other sessions", async () => {
      const u = await withTwoFactor("tfa-off");

      // a second session, signed in with a backup code
      const other = await startTwoFactorLogin(u.username);
      await other.c.post("/login/2fa", { pendingId: other.pendingId, backupCode: u.backupCodes[0] });
      assert.equal((await other.c.get("/me")).status, 200);

      const noCode = await u.c.post("/2fa/disable", { password: PASSWORD });
      assert.equal(noCode.status, 400);
      const wrongPw = await u.c.post("/2fa/disable", { password: "wrong-password", backupCode: u.backupCodes[1] });
      assert.equal(wrongPw.status, 401);

      const off = await u.c.post("/2fa/disable", { password: PASSWORD, backupCode: u.backupCodes[1] });
      assert.equal(off.status, 200);

      assert.equal((await u.c.get("/me")).data.totpEnabled, false); // this session survives
      assert.equal((await other.c.get("/me")).status, 401); // the other one is gone
      assert.equal(db.prepare("SELECT COUNT(*) AS c FROM backup_codes WHERE user_id = ?").get(userId(u.username)).c, 0);

      // signing in no longer asks for a code
      const again = await makeClient(srv.url).post("/login", { username: u.username, password: PASSWORD });
      assert.equal(again.data.requires2FA, undefined);
    });

    it("wrong passwords here count toward the account lockout", async () => {
      const u = await withTwoFactor("tfa-lock");
      for (let i = 0; i < 5; i++) {
        await u.c.post("/2fa/disable", { password: "wrong-password", backupCode: u.backupCodes[2] });
      }
      const login = await makeClient(srv.url).post("/login", { username: u.username, password: PASSWORD });
      assert.equal(login.status, 423);
    });
  });
});
