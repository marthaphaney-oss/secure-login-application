// seed.js — make sure a demo administrator exists every time the server starts.
//
// Why: on Render's free tier the database file is wiped whenever the service
// restarts, and there is no terminal to run `npm run create-admin`. So you put
// ADMIN_USERNAME and ADMIN_PASSWORD in the host's settings and the server
// recreates the admin on boot. If that user already exists, only the role is
// checked: the password is never overwritten.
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
