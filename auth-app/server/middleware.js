import db from "./db.js";
import { getSession } from "./auth.js";

export function authenticate(req, res, next) {
  // Browsers send the session in a cookie. The mobile app can't rely on cookies,
  // so it sends the same token as "Authorization: Bearer <token>".
  const bearer = /^Bearer ([a-f0-9]{64})$/.exec(req.get("authorization") || "");
  const sid = req.cookies?.sid || bearer?.[1];
  if (!sid) return res.status(401).json({ error: "Not authenticated" });
  req.sessionToken = sid;
  const session = getSession(sid);
  if (!session) return res.status(401).json({ error: "Session expired" });

  const user = db
    .prepare("SELECT id, username, totp_enabled FROM users WHERE id = ?")
    .get(session.user_id);
  const roles = db
    .prepare(
      `SELECT r.name FROM roles r
       JOIN user_roles ur ON ur.role_id = r.id
       WHERE ur.user_id = ?`
    )
    .all(session.user_id)
    .map((r) => r.name);

  // totp_enabled is 0/1 in SQLite; expose it as a real boolean for the client
  const { totp_enabled, ...rest } = user;
  req.user = { ...rest, totpEnabled: !!totp_enabled, roles };
  next();
}

export function hasRole(...allowed) {
  return (req, res, next) => {
    const userRoles = req.user?.roles || [];
    if (allowed.some((r) => userRoles.includes(r))) return next();
    return res.status(403).json({ error: "Forbidden" });
  };
}