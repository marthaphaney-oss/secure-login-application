// admin.js — create users with a chosen role, from OUTSIDE the web app.
// Used by the create-admin script and by the "demo admin on startup" seed.
import db from "./db.js";
import { hashPassword } from "./auth.js";

export const ROLES = ["inputer", "admin", "administrator", "manager"];

const giveRole = db.prepare(
  `INSERT OR IGNORE INTO user_roles (user_id, role_id)
   VALUES (?, (SELECT id FROM roles WHERE name = ?))`
);

export const findUser = (username) =>
  db.prepare("SELECT id FROM users WHERE username = ?").get(username);

// Add a role to an existing user. Their password is NOT touched.
export function addRole(userId, role) {
  giveRole.run(userId, role);
}

// Create a user with ONE role (the transaction makes both inserts succeed or fail together)
export async function createUserWithRole(username, password, role) {
  const hash = await hashPassword(password);
  return db.transaction(() => {
    const { lastInsertRowid } = db
      .prepare("INSERT INTO users (username, password_hash, created_at) VALUES (?, ?, ?)")
      .run(username, hash, Date.now());
    giveRole.run(lastInsertRowid, role);
    return lastInsertRowid;
  })();
}
