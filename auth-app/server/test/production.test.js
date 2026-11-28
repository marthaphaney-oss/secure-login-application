// production.test.js — settings that only matter on a real server.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { after, before, describe, it } from "node:test";
import Database from "better-sqlite3";
import { PASSWORD, TEST_ENV, makeClient, removeDir, startServer } from "./support/harness.js";

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// A raw request, so we can look at the exact Set-Cookie header
const raw = (url, p, body, cookie) =>
  fetch(`${url}/api${p}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });

describe("production mode", () => {
  let prod, dev;
  before(async () => {
    prod = await startServer({ env: { NODE_ENV: "production" } });
    dev = await startServer();
  });
  after(async () => {
    await prod.stop();
    await dev.stop();
  });

  it("login cookie is HttpOnly, SameSite=Strict, Secure and expires in 8 hours", async () => {
    await raw(prod.url, "/register", { username: "prodcookie", password: PASSWORD });
    const res = await raw(prod.url, "/login", { username: "prodcookie", password: PASSWORD });
    const cookie = res.headers.getSetCookie().find((c) => c.startsWith("sid="));
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Strict/i);
    assert.match(cookie, /;\s*Secure/i);
    assert.match(cookie, /Max-Age=28800/i); // 8 * 60 * 60
  });

  it("in development the cookie is NOT Secure (localhost has no https)", async () => {
    await raw(dev.url, "/register", { username: "devcookie", password: PASSWORD });
    const res = await raw(dev.url, "/login", { username: "devcookie", password: PASSWORD });
    const cookie = res.headers.getSetCookie().find((c) => c.startsWith("sid="));
    assert.doesNotMatch(cookie, /;\s*Secure/i);
    assert.match(cookie, /HttpOnly/i);
  });

  it("logging out clears the cookie with matching flags", async () => {
    const c = makeClient(prod.url);
    await c.post("/login", { username: "prodcookie", password: PASSWORD });
    const res = await raw(prod.url, "/logout", {}, `sid=${c.cookie()}`);
    const cleared = res.headers.getSetCookie().find((x) => x.startsWith("sid="));
    assert.match(cleared, /^sid=;/);
    assert.match(cleared, /;\s*Secure/i);
    assert.match(cleared, /Expires=Thu, 01 Jan 1970/i);
  });

  it("helmet security headers are on, and Express is not advertised", async () => {
    const res = await fetch(`${prod.url}/api/me`);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert.ok(res.headers.get("x-frame-options") || res.headers.get("content-security-policy"));
    assert.equal(res.headers.get("x-powered-by"), null);
  });

  it("with TRUST_PROXY, rate limits follow X-Forwarded-For instead of the proxy's address", async () => {
    const proxied = await startServer({ env: { TRUST_PROXY: "1", LOGIN_RATE_LIMIT: "2" } });
    try {
      const attempt = (ip) =>
        fetch(`${proxied.url}/api/login`, {
          method: "POST",
          headers: { "content-type": "application/json", "x-forwarded-for": ip },
          body: JSON.stringify({ username: "nobody", password: "whatever-pass" }),
        }).then((r) => r.status);
      assert.equal(await attempt("203.0.113.1"), 401);
      assert.equal(await attempt("203.0.113.1"), 401);
      assert.equal(await attempt("203.0.113.1"), 429); // visitor A used up their 2
      assert.equal(await attempt("203.0.113.2"), 401); // visitor B is counted separately
    } finally {
      await proxied.stop();
    }
  });
});

describe("create-admin script", () => {
  let dir, dbPath;
  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "auth-admin-"));
    dbPath = path.join(dir, "auth.db");
  });
  after(() => removeDir(dir));

  const run = (args, input = "") =>
    spawnSync(process.execPath, ["scripts/create-admin.js", ...args], {
      cwd: serverDir,
      input,
      encoding: "utf8",
      env: { ...process.env, ...TEST_ENV, DB_PATH: dbPath },
    });

  const rolesOf = (username) => {
    const db = new Database(dbPath, { readonly: true });
    const rows = db
      .prepare(
        `SELECT r.name FROM roles r JOIN user_roles ur ON ur.role_id = r.id
         JOIN users u ON u.id = ur.user_id WHERE u.username = ?`
      )
      .all(username);
    db.close();
    return rows.map((r) => r.name).sort();
  };

  it("creates an administrator who can really sign in", async () => {
    const r = run(["firstadmin"], `${PASSWORD}\n${PASSWORD}\n`);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /Created "firstadmin"/);
    assert.ok(!r.stdout.includes(PASSWORD), "the password must never be echoed");
    assert.deepEqual(rolesOf("firstadmin"), ["administrator"]);

    const srv = await startServer({ dbPath });
    try {
      const c = makeClient(srv.url);
      assert.equal((await c.post("/login", { username: "firstadmin", password: PASSWORD })).status, 200);
      assert.equal((await c.get("/users")).status, 200); // admin pages work
    } finally {
      await srv.stop();
    }
  });

  it("refuses mismatched passwords and creates nothing", () => {
    const r = run(["mismatch"], `${PASSWORD}\nsomething-else-1\n`);
    assert.equal(r.status, 1);
    assert.deepEqual(rolesOf("mismatch"), []);
  });

  it("refuses unknown roles and bad usernames", () => {
    assert.equal(run(["someone", "superuser"]).status, 1);
    assert.equal(run(["no spaces allowed"], `${PASSWORD}\n${PASSWORD}\n`).status, 1);
  });

  it("promotes an existing user without touching their password", () => {
    const first = run(["promoted"], `${PASSWORD}\n${PASSWORD}\n`);
    assert.equal(first.status, 0, first.stderr);
    const r = run(["promoted", "manager"]); // no password prompt for existing users
    assert.equal(r.status, 0, r.stderr);
    assert.deepEqual(rolesOf("promoted"), ["administrator", "manager"]);
  });
});
