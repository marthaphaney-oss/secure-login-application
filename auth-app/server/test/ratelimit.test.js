// ratelimit.test.js — the rate limiters, with their REAL defaults (10 each).
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { makeClient, startServer } from "./support/harness.js";

let srv;
before(async () => {
  // An empty value makes the server fall back to its built-in default of 10
  srv = await startServer({ env: { LOGIN_RATE_LIMIT: "", REGISTER_RATE_LIMIT: "" } });
});
after(async () => srv.stop());

describe("login rate limit", () => {
  it("allows 10 attempts, then answers 429", async () => {
    const c = makeClient(srv.url);
    for (let i = 0; i < 10; i++) {
      const r = await c.post("/login", { username: "nobody", password: "whatever-pass" });
      assert.equal(r.status, 401, `attempt ${i + 1} should be allowed`);
    }
    const blocked = await c.post("/login", { username: "nobody", password: "whatever-pass" });
    assert.equal(blocked.status, 429);
  });
});

describe("sign-up rate limit", () => {
  it("allows 10 sign-ups from one address, then answers 429", async () => {
    const c = makeClient(srv.url);
    for (let i = 0; i < 10; i++) {
      const r = await c.post("/register", { username: `bulk${i}`, password: "correct-horse-1" });
      assert.equal(r.status, 200, `sign-up ${i + 1} should be allowed`);
    }
    const blocked = await c.post("/register", { username: "bulk-extra", password: "correct-horse-1" });
    assert.equal(blocked.status, 429);
  });
});
