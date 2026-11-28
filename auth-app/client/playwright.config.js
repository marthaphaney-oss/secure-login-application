// playwright.config.js — browser tests (run with:  npm run test:e2e)
//
// Playwright starts its OWN copy of the server (port 4100, throwaway database)
// and its OWN Vite dev server (port 5174), so these tests never touch your
// real data and can run while `npm run dev` is running.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";

const here = path.dirname(fileURLToPath(import.meta.url));
export const E2E_DB = path.join(here, "..", "server", ".e2e-test.db");
const E2E_AUDIT = path.join(here, "..", "server", ".e2e-audit.db");

// Start every run with an empty database. (Config is also loaded by Playwright's
// worker processes, which have TEST_WORKER_INDEX set. They must not delete it.)
if (process.env.TEST_WORKER_INDEX === undefined) {
  for (const file of [E2E_DB, E2E_AUDIT])
    for (const ext of ["", "-wal", "-shm"]) fs.rmSync(file + ext, { force: true });
}

export default defineConfig({
  testDir: "./e2e",
  workers: 1, // the tests share one database and run in order
  timeout: 60_000,
  reporter: "list",
  use: { baseURL: "http://localhost:5174", colorScheme: "dark", viewport: { width: 1280, height: 800 } },
  webServer: [
    {
      command: "node index.js",
      cwd: "../server",
      url: "http://localhost:4100/api/me",
      ignoreHTTPSErrors: true,
      // 401 from /api/me still means "the server is up"
      reuseExistingServer: false,
      env: {
        PORT: "4100",
        DB_PATH: E2E_DB,
        AUDIT_DB_PATH: E2E_AUDIT, // never touch the real audit.db
        SEED_DEMO_PASSWORD: "correct-horse-1", // demo_inputer / demo_manager / demo_admin / demo_administrator
        PEPPER: "e2e-pepper-e2e-pepper-e2e-pepper-0123",
        TOTP_ENC_KEY: "e2e-enc-key-e2e-enc-key-e2e-enc-key-0123",
        NODE_ENV: "test",
        LOGIN_RATE_LIMIT: "100000",
        REGISTER_RATE_LIMIT: "100000",
      },
    },
    {
      command: "npx vite --port 5174 --strictPort",
      url: "http://localhost:5174",
      reuseExistingServer: false,
      env: { API_URL: "http://localhost:4100" },
    },
  ],
});
