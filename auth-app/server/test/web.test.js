// web.test.js — serving the built client, and the demo-admin seed.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { PASSWORD, makeClient, removeDir, startServer } from "./support/harness.js";

describe("serving the built client", () => {
  const THEME_SCRIPT = "document.documentElement.dataset.theme='dark';";
  let dir, srv;

  before(async () => {
    // A tiny fake "vite build"
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "auth-dist-"));
    fs.mkdirSync(path.join(dir, "assets"));
    fs.writeFileSync(
      path.join(dir, "index.html"),
      `<!doctype html><html><head><script>${THEME_SCRIPT}</script></head>` +
        `<body><div id="root"></div><script type="module" src="/assets/app.js"></script></body></html>`
    );
    fs.writeFileSync(path.join(dir, "assets", "app.js"), "console.log('hi')");
    srv = await startServer({ env: { CLIENT_DIST: dir, NODE_ENV: "production" } });
  });
  after(async () => {
    await srv.stop();
    removeDir(dir);
  });

  it("serves index.html at / and for deep links like /security (so refresh works)", async () => {
    for (const p of ["/", "/security", "/admin"]) {
      const res = await fetch(srv.url + p);
      assert.equal(res.status, 200);
      assert.match(await res.text(), /id="root"/);
    }
  });

  it("serves assets with long caching, and a missing asset is a real 404", async () => {
    const ok = await fetch(`${srv.url}/assets/app.js`);
    assert.equal(ok.status, 200);
    assert.match(ok.headers.get("cache-control"), /immutable/);
    assert.equal((await fetch(`${srv.url}/assets/missing.js`)).status, 404);
  });

  it("unknown /api routes still return JSON 404, not the web page", async () => {
    const res = await fetch(`${srv.url}/api/nope`);
    assert.equal(res.status, 404);
    assert.match(res.headers.get("content-type"), /json/);
  });

  it("the security policy allows ONLY our inline script (by its hash)", async () => {
    const csp = (await fetch(srv.url)).headers.get("content-security-policy");
    const hash = crypto.createHash("sha256").update(THEME_SCRIPT).digest("base64");
    assert.ok(csp.includes(`'sha256-${hash}'`), "the theme script's hash is allowed");
    assert.doesNotMatch(csp, /script-src[^;]*unsafe-inline/); // no blanket permission
    assert.match(csp, /script-src 'self'/);
  });

  it("the API still works next to the web page", async () => {
    const c = makeClient(srv.url);
    assert.equal((await c.post("/register", { username: "webuser", password: PASSWORD })).status, 200);
  });
});

describe("demo admin seed", () => {
  it("creates the admin on start, and never overwrites an existing password", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "auth-seed-"));
    const dbPath = path.join(dir, "auth.db");
    try {
      const env = { ADMIN_USERNAME: "demoadmin", ADMIN_PASSWORD: "first-password-1" };

      let srv = await startServer({ dbPath, env });
      let c = makeClient(srv.url);
      assert.equal((await c.post("/login", { username: "demoadmin", password: "first-password-1" })).status, 200);
      assert.deepEqual((await c.get("/me")).data.roles, ["administrator"]);
      assert.equal((await c.get("/users")).status, 200);
      await srv.stop();

      // Restart with a DIFFERENT password setting: the existing account keeps its password
      srv = await startServer({ dbPath, env: { ...env, ADMIN_PASSWORD: "second-password-2" } });
      c = makeClient(srv.url);
      assert.equal((await c.post("/login", { username: "demoadmin", password: "second-password-2" })).status, 401);
      assert.equal((await c.post("/login", { username: "demoadmin", password: "first-password-1" })).status, 200);
      await srv.stop();
    } finally {
      removeDir(dir);
    }
  });

  it("a bad seed setting is skipped with a warning; the server still starts", async () => {
    const srv = await startServer({ env: { ADMIN_USERNAME: "x", ADMIN_PASSWORD: "short" } });
    try {
      assert.ok(srv.isAlive());
      assert.match(srv.output(), /Admin seed skipped/);
    } finally {
      await srv.stop();
    }
  });
});
