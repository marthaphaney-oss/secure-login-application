// seed.js — make sure a demo administrator exists every time the server starts.
//
// Why: on Render's free tier the database file is wiped whenever the service
// restarts, and there is no terminal to run `npm run create-admin`. So you put
// ADMIN_USERNAME and ADMIN_PASSWORD in the host's settings and the server
// recreates the admin on boot. If that user already exists, only the role is
// checked: the password is never overwritten.
import db from "./db.js";
import { addRole, createUserWithRole, findUser } from "./admin.js";
import * as v from "./validate.js";

export async function seedAdmin(env = process.env) {
  const { ADMIN_USERNAME, ADMIN_PASSWORD } = env;
  if (!ADMIN_USERNAME && !ADMIN_PASSWORD) return; // feature not used
  if (!ADMIN_USERNAME || !ADMIN_PASSWORD) {
    console.warn("Admin seed skipped: set BOTH ADMIN_USERNAME and ADMIN_PASSWORD.");
    return;
  }
  try {
    const username = v.username(ADMIN_USERNAME);
    v.newPassword(ADMIN_PASSWORD);
    const existing = findUser(username);
    if (existing) addRole(existing.id, "administrator");
    else await createUserWithRole(username, ADMIN_PASSWORD, "administrator");
    console.log(`Admin "${username}" is ready.`);
  } catch (e) {
    // A typo in a setting shouldn't stop the whole server, but should be visible
    console.warn(`Admin seed skipped: ${e.message}`);
  }
}

// ---------- Demo accounts and sample records ----------
// SEED_DEMO_PASSWORD=<password> creates one user per role (so you can show the
// different menus) plus a few records (so there is something to back up).
// Same reason as above: Render's free tier forgets everything on restart.
export const DEMO_USERS = [
  ["demo_inputer", "inputer"],
  ["demo_manager", "manager"],
  ["demo_admin", "admin"],
  ["demo_administrator", "administrator"],
];

export async function seedDemo(env = process.env) {
  const password = env.SEED_DEMO_PASSWORD;
  if (!password) return;
  try {
    v.newPassword(password);
    for (const [username, role] of DEMO_USERS) {
      const existing = findUser(username);
      if (existing) addRole(existing.id, role);
      else await createUserWithRole(username, password, role);
    }
    if (db.prepare("SELECT COUNT(*) AS c FROM records").get().c === 0) {
      const insert = db.prepare("INSERT INTO records (title, body, created_by, created_at) VALUES (?, ?, ?, ?)");
      const samples = [
        ["Customer order #1001", "Two laptops, delivery to Accra."],
        ["Supplier invoice 0457", "Paid by bank transfer."],
        ["Stock count, warehouse A", "142 items counted, 3 damaged."],
        ["Meeting notes", "Agreed to review access roles monthly."],
        ["Support ticket 88", "User could not reset 2FA; resolved."],
      ];
      samples.forEach(([t, b], i) => insert.run(t, b, "demo_inputer", Date.now() - i * 3600_000));
    }
    console.log("Demo users ready: " + DEMO_USERS.map(([u]) => u).join(", "));
  } catch (e) {
    console.warn(`Demo seed skipped: ${e.message}`);
  }
}
