// features.test.js — audit trail, reports, settings, backup/restore, roles,
// records, PGP keys and mobile (bearer) sign-in.
//
// The server is started with SEED_DEMO_PASSWORD, which creates one user per
// role: demo_inputer, demo_manager, demo_admin, demo_administrator
// (all with the password PASSWORD) plus 5 sample records.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import Database from "better-sqlite3";
import * as openpgp from "openpgp";
import { PASSWORD, makeClient, removeDir, startServer } from "./support/harness.js";

let srv;
const asUser = async (username) => {
  const c = makeClient(srv.url);
  const r = await c.post("/login", { username, password: PASSWORD });
  assert.equal(r.status, 200, `${username} should sign in`);
  return c;
};
const boss = () => asUser("demo_administrator");
let n = 0;
const fresh = async (prefix = "tmp") => {
  const username = `${prefix}${++n}`;
  assert.equal((await makeClient(srv.url).post("/register", { username, password: PASSWORD })).status, 200);
  return username;
};
const idOf = async (c, username) => (await c.get("/users")).data.find((u) => u.username === username).id;
const actions = async (c) => (await c.get("/admin/audit?limit=500")).data.events;

// Make a real PGP key pair, like Kleopatra would
async function makeKeyPair(name) {
  return openpgp.generateKey({
    type: "ecc",
    curve: "curve25519",
    userIDs: [{ name, email: `${name}@example.com` }],
    format: "armored",
  });
}

before(async () => {
  srv = await startServer({ env: { SEED_DEMO_PASSWORD: PASSWORD } });
});
after(async () => srv.stop());

describe("who may open the Admin Dashboard", () => {
  it("only 'administrator' - everyone else gets 403, visitors get 401", async () => {
    const paths = ["/admin/status", "/admin/reports/users", "/admin/audit", "/admin/settings", "/admin/backups", "/admin/deleted-users"];
    for (const p of paths) assert.equal((await makeClient(srv.url).get(p)).status, 401, p);
    for (const who of ["demo_inputer", "demo_manager", "demo_admin"]) {
      const c = await asUser(who);
      for (const p of paths) assert.equal((await c.get(p)).status, 403, `${who} ${p}`);
    }
    for (const p of paths) assert.equal((await (await boss()).get(p)).status, 200, p);
  });

  it("status shows the current state of the system", async () => {
    const s = (await (await boss()).get("/admin/status")).data;
    assert.equal(s.users >= 4, true);
    assert.equal(s.records, 5);
    assert.equal(s.auditChain.ok, true);
    assert.deepEqual(s.roleCounts.map((r) => r.name), ["inputer", "admin", "administrator", "manager"]);
    assert.equal(s.settings.max_failed_logins, 5);
  });
});

describe("demo seed", () => {
  it("creates one user per role, each landing on the right permissions", async () => {
    const roles = async (u) => (await (await asUser(u)).get("/me")).data.roles;
    assert.deepEqual(await roles("demo_inputer"), ["inputer"]);
    assert.deepEqual(await roles("demo_manager"), ["manager"]);
    assert.deepEqual(await roles("demo_admin"), ["admin"]);
    assert.deepEqual(await roles("demo_administrator"), ["administrator"]);
  });
});

describe("reports: users, hash, salt, pepper", () => {
  it("lists every user with salt and hash taken apart; the pepper stays hidden by default", async () => {
    const r = (await (await boss()).get("/admin/reports/users")).data;
    const u = r.users.find((x) => x.username === "demo_inputer");
    assert.match(u.algorithm, /^argon2id/);
    assert.ok(u.salt.length >= 16 && u.hash.length >= 32);
    assert.ok(u.storedValue.includes(u.salt) && u.storedValue.includes(u.hash));
    assert.equal(r.pepper.shown, false);
    assert.equal(r.pepper.value, null);
    assert.match(r.pepper.fingerprint, /^[0-9a-f]{16}$/);
  });

  it("two users with the SAME password still get different salts and hashes", async () => {
    const r = (await (await boss()).get("/admin/reports/users")).data.users;
    const a = r.find((x) => x.username === "demo_inputer");
    const b = r.find((x) => x.username === "demo_manager"); // same password in this test setup
    assert.notEqual(a.salt, b.salt);
    assert.notEqual(a.hash, b.hash);
  });

  it("the live demo shows salting and the pepper step", async () => {
    const d = (await (await boss()).post("/admin/reports/hash-demo", { password: "my-demo-password" })).data;
    assert.equal(d.saltsDiffer, true);
    assert.equal(d.hashesDiffer, true);
    assert.match(d.hmacOfPassword, /^[0-9a-f]{64}$/);
    assert.equal(d.pepper, null);
    assert.equal(JSON.stringify(d).includes("my-demo-password"), false, "the password is never echoed");
  });

  it("the pepper is shown only when the server is deliberately set to show it", async () => {
    const shown = await startServer({ env: { SHOW_PEPPER: "true", ADMIN_USERNAME: "root1", ADMIN_PASSWORD: PASSWORD } });
    try {
      const c = makeClient(shown.url);
      await c.post("/login", { username: "root1", password: PASSWORD });
      const r = (await c.get("/admin/reports/users")).data;
      assert.equal(r.pepper.shown, true);
      assert.equal(r.pepper.value.length >= 32, true);
    } finally {
      await shown.stop();
    }
  });
});

describe("audit trail", () => {
  it("records sign-ins, failures, user changes and report views, and the chain verifies", async () => {
    const name = await fresh("aud");
    await makeClient(srv.url).post("/login", { username: name, password: "wrong-password" });
    await makeClient(srv.url).post("/login", { username: name, password: PASSWORD });
    const c = await boss();
    await c.get("/admin/reports/users");
    const seen = (await actions(c)).filter((e) => e.target === name || e.action === "report_viewed").map((e) => e.action);
    for (const a of ["register", "login_failed", "login", "report_viewed"]) assert.ok(seen.includes(a), a);
    assert.deepEqual((await c.get("/admin/audit/verify")).data.ok, true);
  });

  it("never stores passwords or tokens in the log", async () => {
    const text = JSON.stringify(await actions(await boss()));
    assert.equal(text.includes(PASSWORD), false);
    assert.equal(/[a-f0-9]{64}/.test(text.replace(/"hash":"[a-f0-9]{64}"/g, "")), false);
  });

  it("deleting a user leaves a permanent record in the separate deleted-users database", async () => {
    const c = await boss();
    const name = await fresh("gone");
    const id = await idOf(c, name);
    assert.equal((await c.delete(`/users/${id}`)).status, 200);
    const gone = (await c.get("/admin/deleted-users")).data.find((d) => d.username === name);
    assert.ok(gone);
    assert.deepEqual(gone.roles, ["inputer"]);
    assert.equal(gone.deleted_by, "demo_administrator");
    assert.ok((await actions(c)).some((e) => e.action === "user_deleted" && e.target === name));
  });

  it("the log cannot be edited, and an edit made behind the app's back is detected", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "auth-tamper-"));
    const dbPath = path.join(dir, "auth.db");
    const s = await startServer({ dbPath, env: { ADMIN_USERNAME: "root2", ADMIN_PASSWORD: PASSWORD } });
    try {
      const c = makeClient(s.url);
      await c.post("/login", { username: "root2", password: PASSWORD });
      await c.post("/login", { username: "root2", password: "nope-nope-1" }); // a failed attempt to hide later
      assert.equal((await c.get("/admin/audit/verify")).data.ok, true);

      const adb = new Database(path.join(dir, "audit.db"));
      assert.throws(() => adb.prepare("UPDATE audit_log SET actor = 'someone-else'").run(), /append-only/);
      assert.throws(() => adb.prepare("DELETE FROM audit_log").run(), /append-only/);

      // An attacker with file access removes the safety triggers, then rewrites history
      adb.exec("DROP TRIGGER audit_log_no_update");
      adb.prepare("UPDATE audit_log SET actor = 'innocent' WHERE action = 'login_failed'").run();
      adb.close();

      const check = (await c.get("/admin/audit/verify")).data;
      assert.equal(check.ok, false);
      assert.ok(check.brokenAt >= 1);
    } finally {
      await s.stop();
      removeDir(dir);
    }
  });
});

describe("settings", () => {
  it("are validated, saved, and the change is logged", async () => {
    const c = await boss();
    assert.equal((await c.put("/admin/settings", { nonsense: 1 })).status, 400);
    assert.equal((await c.put("/admin/settings", { backup_keep: 0 })).status, 400);
    assert.equal((await c.put("/admin/settings", { lock_minutes: "abc" })).status, 400);
    assert.equal((await c.put("/admin/settings", { backup_keep: 7 })).data.values.backup_keep, 7);
    assert.equal((await c.get("/admin/settings")).data.values.backup_keep, 7);
    const e = (await actions(c)).find((x) => x.action === "settings_changed" && x.detail.includes("backup_keep"));
    assert.match(e.detail, /10 -> 7/);
    await c.put("/admin/settings", { backup_keep: 10 });
  });

  it("really change behaviour: lowering the lockout limit locks accounts sooner", async () => {
    const c = await boss();
    await c.put("/admin/settings", { max_failed_logins: 3 });
    try {
      const name = await fresh("lk");
      const wrong = () => makeClient(srv.url).post("/login", { username: name, password: "wrong-password" });
      assert.equal((await wrong()).status, 401);
      assert.equal((await wrong()).status, 401);
      assert.equal((await wrong()).status, 401); // 3rd wrong password locks the account
      assert.equal((await makeClient(srv.url).post("/login", { username: name, password: PASSWORD })).status, 423);
      assert.ok((await actions(c)).some((e) => e.action === "account_locked" && e.actor === name));
    } finally {
      await c.put("/admin/settings", { max_failed_logins: 5 });
    }
  });
});

describe("roles", () => {
  it("an administrator can set roles; the change is logged with before and after", async () => {
    const c = await boss();
    const name = await fresh("rl");
    const id = await idOf(c, name);
    const r = await c.put(`/admin/users/${id}/roles`, { roles: ["inputer", "manager"] });
    assert.deepEqual(r.data.roles, ["inputer", "manager"]);
    const e = (await actions(c)).find((x) => x.action === "roles_changed" && x.target === name);
    assert.match(e.detail, /inputer -> inputer,manager/);
  });

  it("refuses bad input: own roles, empty, unknown, duplicates, missing user; others get 403", async () => {
    const c = await boss();
    const name = await fresh("rl");
    const id = await idOf(c, name);
    const me = await idOf(c, "demo_administrator");
    assert.equal((await c.put(`/admin/users/${me}/roles`, { roles: ["inputer"] })).status, 400);
    assert.equal((await c.put(`/admin/users/${id}/roles`, { roles: [] })).status, 400);
    assert.equal((await c.put(`/admin/users/${id}/roles`, { roles: ["superuser"] })).status, 400);
    assert.equal((await c.put(`/admin/users/${id}/roles`, { roles: ["admin", "admin"] })).status, 400);
    assert.equal((await c.put(`/admin/users/999999/roles`, { roles: ["admin"] })).status, 404);
    assert.equal((await (await asUser("demo_admin")).put(`/admin/users/${id}/roles`, { roles: ["admin"] })).status, 403);
  });
});

describe("records: add, modify, delete, with authorization", () => {
  it("an inputer adds records and sees only their own; managers and admins see all", async () => {
    const name = await fresh("rec");
    const mine = makeClient(srv.url);
    await mine.post("/login", { username: name, password: PASSWORD });
    assert.equal((await mine.post("/records", { title: "My first record", body: "hello" })).status, 200);
    const own = (await mine.get("/records")).data;
    assert.deepEqual(own.map((r) => r.title), ["My first record"]);
    assert.ok((await (await asUser("demo_manager")).get("/records")).data.length >= 6);
    assert.ok((await (await asUser("demo_admin")).get("/records")).data.length >= 6);
  });

  it("modify: the owner or a manager; not another inputer. delete: admin or administrator only", async () => {
    const owner = await fresh("own");
    const other = await fresh("oth");
    const co = makeClient(srv.url), cx = makeClient(srv.url);
    await co.post("/login", { username: owner, password: PASSWORD });
    await cx.post("/login", { username: other, password: PASSWORD });
    const id = (await co.post("/records", { title: "Original", body: "" })).data.id;

    assert.equal((await cx.put(`/records/${id}`, { title: "Hacked" })).status, 403);
    assert.equal((await co.put(`/records/${id}`, { title: "Edited by owner" })).status, 200);
    assert.equal((await (await asUser("demo_manager")).put(`/records/${id}`, { title: "Edited by manager" })).status, 200);

    assert.equal((await co.delete(`/records/${id}`)).status, 403); // even the owner can't delete
    assert.equal((await (await asUser("demo_manager")).delete(`/records/${id}`)).status, 403);
    assert.equal((await (await asUser("demo_admin")).delete(`/records/${id}`)).status, 200);
    assert.equal((await (await asUser("demo_admin")).delete(`/records/${id}`)).status, 404);
  });

  it("validates input", async () => {
    const c = await asUser("demo_inputer");
    assert.equal((await c.post("/records", { title: "" })).status, 400);
    assert.equal((await c.post("/records", { title: "x".repeat(101) })).status, 400);
    assert.equal((await c.post("/records", { title: "ok", body: 5 })).status, 400);
    assert.equal((await c.put("/records/abc", { title: "ok" })).status, 400);
  });
});

describe("backup and restore", () => {
  it("a backup holds users, roles, records and settings, but no sessions or 2FA secrets", async () => {
    const c = await boss();
    const made = (await c.post("/admin/backups")).data;
    assert.equal(made.trigger, "manual");
    assert.ok(made.summary.users >= 4 && made.summary.records >= 5);
    const file = await c.raw(`/admin/backups/${made.id}/download`);
    assert.equal(file.status, 200);
    assert.match(file.headers.get("content-disposition"), /backup-\d+\.json/);
    const content = JSON.parse(file.text);
    assert.equal(content.format, 1);
    assert.ok(content.users.every((u) => u.username && u.roles && u.passwordHash));
    assert.equal(/totp|session|backup_codes/i.test(file.text), false);
    assert.ok((await c.get("/admin/backups")).data.some((b) => b.id === made.id));
  });

  it("restore changes the CONFIGURATION (roles, settings) but not the data (users, records)", async () => {
    // "1 October": Ama exists and is given the admin role. A backup is taken.
    const c = await boss();
    const ama = await fresh("ama");
    const amaId = await idOf(c, ama);
    await c.put(`/admin/users/${amaId}/roles`, { roles: ["inputer", "admin"] });
    await c.put("/admin/settings", { lock_minutes: 30 });
    const oct1 = (await c.post("/admin/backups")).data;

    // "2 October": roles and settings change, a user is added, a record is entered, someone is deleted
    await c.put(`/admin/users/${amaId}/roles`, { roles: ["inputer"] });
    await c.put("/admin/settings", { lock_minutes: 5 });
    const kofi = await fresh("kofi");
    const doomed = await fresh("doomed");
    const recId = (await (await asUser("demo_inputer")).post("/records", { title: "Entered on 2 Oct", body: "" })).data.id;
    await c.delete(`/users/${await idOf(c, doomed)}`);

    // Restore the 1 October backup
    const r = await c.post("/admin/restore", { backupId: oct1.id });
    assert.equal(r.status, 200);

    // Configuration came back...
    const amaNow = (await c.get("/users")).data.find((u) => u.username === ama);
    assert.deepEqual(amaNow.roles.sort(), ["admin", "inputer"]);
    assert.equal((await c.get("/admin/settings")).data.values.lock_minutes, 30);
    // ...but the data was NOT touched
    assert.ok((await c.get("/users")).data.some((u) => u.username === kofi), "new user is still there");
    assert.ok((await c.get("/records")).data.some((x) => x.id === recId), "new record is still there");
    assert.equal((await c.get("/users")).data.some((u) => u.username === doomed), false, "deleted user is not brought back");

    // A safety backup was taken first, so the restore itself can be undone; and it is logged
    assert.ok((await c.get("/admin/backups")).data.some((b) => b.id === r.data.safetyBackupId && b.trigger === "pre-restore"));
    assert.ok((await actions(c)).some((e) => e.action === "backup_restored"));
    await c.put("/admin/settings", { lock_minutes: 15 });
  });

  it("restoring from an uploaded file works; users that no longer exist are reported, not recreated", async () => {
    const c = await boss();
    const ghost = await fresh("ghost");
    const made = (await c.post("/admin/backups")).data;
    const file = JSON.parse((await c.raw(`/admin/backups/${made.id}/download`)).text);
    await c.delete(`/users/${await idOf(c, ghost)}`);
    const r = await c.post("/admin/restore", { backup: file });
    assert.equal(r.status, 200);
    assert.ok(r.data.missingUsers.includes(ghost));
    assert.equal((await c.get("/users")).data.some((u) => u.username === ghost), false);
  });

  it("never changes the roles of the administrator who is restoring (no self-lockout)", async () => {
    const c = await boss();
    const made = (await c.post("/admin/backups")).data;
    const file = JSON.parse((await c.raw(`/admin/backups/${made.id}/download`)).text);
    file.users.find((u) => u.username === "demo_administrator").roles = ["inputer"]; // a tampered file
    const r = await c.post("/admin/restore", { backup: file });
    assert.equal(r.data.skippedSelf, true);
    assert.equal((await c.get("/admin/status")).status, 200); // still an administrator
  });

  it("rejects broken or malicious backup files and changes nothing", async () => {
    const c = await boss();
    const before = (await c.get("/admin/settings")).data.values;
    assert.equal((await c.post("/admin/restore", {})).status, 400);
    assert.equal((await c.post("/admin/restore", { backup: { format: 99 } })).status, 400);
    assert.equal((await c.post("/admin/restore", { backup: { format: 1, users: [{ username: "x", roles: ["root"] }], settings: {} } })).status, 400);
    assert.equal((await c.post("/admin/restore", { backup: { format: 1, users: [], settings: { backup_keep: 9999 } } })).status, 400);
    assert.equal((await c.post("/admin/restore", { backupId: 999999 })).status, 404);
    assert.deepEqual((await c.get("/admin/settings")).data.values, before);
  });

  it("accepts a big backup file upload (more than the normal 10kb limit)", async () => {
    const c = await boss();
    const users = Array.from({ length: 400 }, (_, i) => ({ username: `bulk_user_${i}`, roles: ["inputer"] }));
    const r = await c.post("/admin/restore", { backup: { format: 1, users, settings: {} } });
    assert.equal(r.status, 200);
    assert.equal(r.data.missingUsers.length, 400);
  });

  it("keeps only as many backups as the setting says", async () => {
    const c = await boss();
    await c.put("/admin/settings", { backup_keep: 3 });
    for (let i = 0; i < 5; i++) await c.post("/admin/backups");
    assert.equal((await c.get("/admin/backups")).data.length, 3);
    await c.put("/admin/settings", { backup_keep: 10 });
  });
});

describe("public keys (PGP)", () => {
  it("anyone signed in can upload a PUBLIC key and see the directory", async () => {
    const { publicKey } = await makeKeyPair("Amina");
    const name = await fresh("pgp");
    const c = makeClient(srv.url);
    await c.post("/login", { username: name, password: PASSWORD });
    const up = await c.post("/keys", { armored: publicKey });
    assert.equal(up.status, 200);
    assert.match(up.data.fingerprint, /^[0-9A-F]{40,64}$/);
    const list = (await c.get("/keys")).data;
    const mine = list.find((k) => k.owner === name);
    assert.match(mine.identities, /Amina/);
    assert.equal(mine.armored.includes("PUBLIC KEY BLOCK"), true);
    assert.equal((await makeClient(srv.url).get("/keys")).status, 401);
  });

  it("refuses private keys, garbage, and a key already uploaded by someone else", async () => {
    const { publicKey, privateKey } = await makeKeyPair("Kwame");
    const a = makeClient(srv.url), b = makeClient(srv.url);
    const na = await fresh("ka"), nb = await fresh("kb");
    await a.post("/login", { username: na, password: PASSWORD });
    await b.post("/login", { username: nb, password: PASSWORD });

    const priv = await a.post("/keys", { armored: privateKey });
    assert.equal(priv.status, 400);
    assert.match(priv.data.error, /PRIVATE/);
    assert.equal((await a.post("/keys", { armored: "not a key at all, just some text that is long enough to pass" })).status, 400);
    assert.equal((await a.post("/keys", {})).status, 400);

    assert.equal((await a.post("/keys", { armored: publicKey })).status, 200);
    assert.equal((await b.post("/keys", { armored: publicKey })).status, 409);
    assert.equal((await a.post("/keys", { armored: publicKey })).status, 200); // re-uploading your own is fine
  });

  it("an administrator can download a backup ENCRYPTED to a key; only the private key opens it", async () => {
    const mine = await makeKeyPair("Lecturer");
    const other = await makeKeyPair("Stranger");
    const lecturer = makeClient(srv.url);
    const ln = await fresh("lecturer");
    await lecturer.post("/login", { username: ln, password: PASSWORD });
    await lecturer.post("/keys", { armored: mine.publicKey });

    const c = await boss();
    const keyId = (await c.get("/keys")).data.find((k) => k.owner === ln).id;
    const made = (await c.post("/admin/backups")).data;
    const file = await c.raw(`/admin/backups/${made.id}/download?keyId=${keyId}`);
    assert.equal(file.status, 200);
    assert.match(file.headers.get("content-disposition"), /\.json\.asc/);
    assert.match(file.text, /BEGIN PGP MESSAGE/);
    assert.equal(file.text.includes("demo_inputer"), false, "nothing readable in the encrypted file");

    const message = await openpgp.readMessage({ armoredMessage: file.text });
    const opened = await openpgp.decrypt({ message, decryptionKeys: await openpgp.readPrivateKey({ armoredKey: mine.privateKey }) });
    assert.equal(JSON.parse(opened.data).format, 1);
    await assert.rejects(openpgp.decrypt({ message, decryptionKeys: await openpgp.readPrivateKey({ armoredKey: other.privateKey }) }));

    assert.equal((await c.raw(`/admin/backups/${made.id}/download?keyId=999999`)).status, 404);
    assert.ok((await actions(c)).some((e) => e.action === "backup_downloaded" && e.detail.includes("encryptedFor")));
  });

  it("people can remove their own key", async () => {
    const { publicKey } = await makeKeyPair("Temp");
    const name = await fresh("rm");
    const c = makeClient(srv.url);
    await c.post("/login", { username: name, password: PASSWORD });
    await c.post("/keys", { armored: publicKey });
    assert.equal((await c.delete("/keys/mine")).status, 200);
    assert.equal((await c.get("/keys")).data.some((k) => k.owner === name), false);
  });
});

describe("mobile sign-in (bearer token)", () => {
  it("returns a token only when the app asks for it, and the token works like the cookie", async () => {
    const web = await fetch(`${srv.url}/api/login`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ username: "demo_inputer", password: PASSWORD }) });
    assert.equal((await web.json()).token, undefined);

    const app = await fetch(`${srv.url}/api/login`, { method: "POST", headers: { "content-type": "application/json", "x-client": "mobile" }, body: JSON.stringify({ username: "demo_inputer", password: PASSWORD }) });
    const { token } = await app.json();
    assert.match(token, /^[a-f0-9]{64}$/);

    const me = await fetch(`${srv.url}/api/me`, { headers: { authorization: `Bearer ${token}` } });
    assert.equal(me.status, 200);
    assert.equal((await me.json()).username, "demo_inputer");

    assert.equal((await fetch(`${srv.url}/api/me`, { headers: { authorization: `Bearer ${"0".repeat(64)}` } })).status, 401);
    assert.equal((await fetch(`${srv.url}/api/me`, { headers: { authorization: "Bearer nonsense" } })).status, 401);

    const out = await fetch(`${srv.url}/api/logout`, { method: "POST", headers: { authorization: `Bearer ${token}` } });
    assert.equal(out.status, 200);
    assert.equal((await fetch(`${srv.url}/api/me`, { headers: { authorization: `Bearer ${token}` } })).status, 401);
  });
});
