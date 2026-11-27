// create-admin.js — make the first administrator (or promote an existing user).
//
//   npm run create-admin -- alice            -> alice becomes "administrator"
//   npm run create-admin -- alice manager    -> pick a different role
//
// Why a script? Registration only creates "inputer" accounts, and the admin
// pages need a higher role, so somebody must be promoted from OUTSIDE the web
// app. Running this on the server needs access to the machine: exactly the
// people who should be able to do it.
import "dotenv/config";
import readline from "node:readline";
import { Writable } from "node:stream";
import db from "../db.js";
import { hashPassword } from "../auth.js";
import * as v from "../validate.js";

const ROLES = ["inputer", "admin", "administrator", "manager"];

function fail(message) {
  console.error(`\n${message}`);
  process.exit(1);
}

// Read typed lines one at a time WITHOUT showing them (for passwords).
// One readline for the whole script: lines typed (or piped in) early are kept
// in its queue instead of being lost between questions.
let muted = false;
const output = new Writable({
  write(chunk, _enc, done) {
    if (!muted) process.stdout.write(chunk);
    done();
  },
});
const rl = readline.createInterface({ input: process.stdin, output, terminal: Boolean(process.stdin.isTTY) });
const lines = rl[Symbol.asyncIterator]();

async function askHidden(question) {
  process.stdout.write(question);
  muted = true;
  const { value } = await lines.next(); // undefined if input ended
  muted = false;
  process.stdout.write("\n");
  return value ?? "";
}

const [name, role = "administrator"] = process.argv.slice(2);
if (!name) fail("Usage: npm run create-admin -- <username> [role]");
if (!ROLES.includes(role)) fail(`Role must be one of: ${ROLES.join(", ")}`);

let username;
try {
  username = v.username(name);
} catch (e) {
  fail(e.message);
}

const giveRole = db.prepare(
  `INSERT OR IGNORE INTO user_roles (user_id, role_id)
   VALUES (?, (SELECT id FROM roles WHERE name = ?))`
);
const existing = db.prepare("SELECT id FROM users WHERE username = ?").get(username);

if (existing) {
  // Already registered: just add the role. Their password is NOT touched.
  giveRole.run(existing.id, role);
  console.log(`"${username}" already exists. Added the "${role}" role.`);
} else {
  const password = await askHidden("Password (min 8 characters): ");
  const again = await askHidden("Repeat password: ");
  if (password !== again) fail("Passwords don't match. Nothing was created.");
  try {
    v.newPassword(password);
  } catch (e) {
    fail(e.message);
  }

  const hash = await hashPassword(password);
  db.transaction(() => {
    const { lastInsertRowid } = db
      .prepare("INSERT INTO users (username, password_hash, created_at) VALUES (?, ?, ?)")
      .run(username, hash, Date.now());
    giveRole.run(lastInsertRowid, role);
  })();
  console.log(`Created "${username}" with the "${role}" role.`);
}
rl.close();
