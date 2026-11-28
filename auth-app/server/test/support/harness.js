// harness.js — helpers shared by the API tests.
//
// Each test file starts its OWN copy of the server (a real child process) on a
// random free port, with a throwaway database in your temp folder. So tests:
//   - never touch your real auth.db
//   - never clash with `npm run dev` on port 4000
//   - exercise the real thing: real HTTP requests, real cookies
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const serverDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export const PASSWORD = "correct-horse-1";

// Secrets used ONLY by the test servers (the real ones stay in your .env)
export const TEST_ENV = {
  PEPPER: "test-pepper-test-pepper-test-pepper-0123",
  TOTP_ENC_KEY: "test-enc-key-test-enc-key-test-enc-key-0123",
  NODE_ENV: "test",
};

// Delete a temp folder, but never fail a test run over it. On Windows a file
// can't be deleted while a program (like SQLite) still has it open; the OS
// cleans the temp folder eventually, so we just retry briefly and move on.
export function removeDir(dir) {
  try {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  } catch {
    /* harmless leftover in the temp folder */
  }
}

// Ask the OS for a port nobody is using
function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

// Start the server. Returns { url, dbPath, output(), isAlive(), stop() }.
export async function startServer({ env = {}, dbPath } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "auth-test-"));
  dbPath ??= path.join(dir, "auth.db");
  const port = await freePort();

  const child = spawn(process.execPath, ["index.js"], {
    cwd: serverDir,
    env: {
      ...process.env,
      ...TEST_ENV,
      PORT: String(port),
      DB_PATH: dbPath,
      LOGIN_RATE_LIMIT: "100000", // the rate limiters have their own test
      REGISTER_RATE_LIMIT: "100000",
      ...env,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let output = "";
  child.stdout.on("data", (d) => (output += d));
  child.stderr.on("data", (d) => (output += d));

  // Wait until the server says it is listening (or fail with its output)
  await new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Server did not start in time:\n${output}`)),
      15000
    );
    const poll = setInterval(() => {
      if (output.includes("Auth server on")) {
        clearTimeout(timer);
        clearInterval(poll);
        resolve();
      }
    }, 50);
    child.once("exit", () => {
      clearTimeout(timer);
      clearInterval(poll);
      reject(new Error(`Server exited early:\n${output}`));
    });
  });

  return {
    url: `http://localhost:${port}`,
    dbPath,
    output: () => output,
    isAlive: () => child.exitCode === null,
    async stop() {
      if (child.exitCode === null) {
        child.kill();
        await new Promise((r) => child.once("exit", r));
      }
      removeDir(dir);
    },
  };
}

// A tiny HTTP client that remembers the session cookie, like a browser tab.
// Returns { status, data } for every call and never throws on 4xx/5xx.
export function makeClient(baseUrl) {
  let sid = null;

  async function request(method, urlPath, body) {
    const headers = {};
    let payload;
    if (body !== undefined) {
      headers["content-type"] = "application/json";
      payload = typeof body === "string" ? body : JSON.stringify(body);
    }
    if (sid) headers.cookie = `sid=${sid}`;

    const res = await fetch(`${baseUrl}/api${urlPath}`, { method, headers, body: payload });

    // Keep the session cookie in sync, like a browser would
    for (const line of res.headers.getSetCookie?.() ?? []) {
      const m = /^sid=([^;]*)/.exec(line);
      if (m) sid = m[1] || null; // an empty value means "cleared"
    }

    let data = null;
    try {
      data = await res.json();
    } catch {
      /* no JSON body */
    }
    return { status: res.status, data };
  }

  return {
    get: (p) => request("GET", p),
    post: (p, b) => request("POST", p, b),
    put: (p, b) => request("PUT", p, b),
    delete: (p) => request("DELETE", p),
    // For file downloads: returns { status, text, headers } instead of JSON
    async raw(p, extraHeaders = {}) {
      const headers = { ...extraHeaders };
      if (sid && !headers.authorization) headers.cookie = `sid=${sid}`;
      const res = await fetch(`${baseUrl}/api${p}`, { headers });
      return { status: res.status, text: await res.text(), headers: res.headers };
    },
    cookie: () => sid,
    setCookie: (value) => {
      sid = value;
    },
  };
}
