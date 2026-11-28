// keyRoutes.js — /api/keys: the public-key page. Every signed-in user can
// upload ONE public PGP key and see everyone's. Private keys are refused.
import express from "express";
import db from "./db.js";
import { logEvent } from "./audit.js";
import { HttpError, asyncHandler } from "./http.js";
import { authenticate } from "./middleware.js";
import { parsePublicKey } from "./pgp.js";
import * as v from "./validate.js";

const router = express.Router();
router.use(authenticate);

const note = (req, action, target = "", detail = "") =>
  logEvent({ actor: req.user.username, action, target, detail, ip: req.ip });

router.get(
  "/",
  asyncHandler(async (_req, res) => {
    res.json(
      db
        .prepare(
          `SELECT k.id, u.username AS owner, k.fingerprint, k.identities, k.armored, k.created_at
           FROM pgp_keys k JOIN users u ON u.id = k.user_id ORDER BY k.id DESC`
        )
        .all()
    );
  })
);

// Uploading again replaces your previous key
router.post(
  "/",
  asyncHandler(async (req, res) => {
    const parsed = await parsePublicKey(v.body(req).armored);
    const taken = db
      .prepare("SELECT u.username FROM pgp_keys k JOIN users u ON u.id = k.user_id WHERE k.fingerprint = ? AND k.user_id != ?")
      .get(parsed.fingerprint, req.user.id);
    if (taken) throw new HttpError(409, "That key was already uploaded by another user");
    db.transaction(() => {
      db.prepare("DELETE FROM pgp_keys WHERE user_id = ?").run(req.user.id);
      db.prepare(
        "INSERT INTO pgp_keys (user_id, fingerprint, identities, armored, created_at) VALUES (?, ?, ?, ?, ?)"
      ).run(req.user.id, parsed.fingerprint, parsed.identities, parsed.armored, Date.now());
    })();
    note(req, "key_uploaded", parsed.fingerprint);
    res.json({ ok: true, fingerprint: parsed.fingerprint });
  })
);

router.delete(
  "/mine",
  asyncHandler(async (req, res) => {
    const r = db.prepare("DELETE FROM pgp_keys WHERE user_id = ?").run(req.user.id);
    if (r.changes) note(req, "key_removed");
    res.json({ ok: true });
  })
);

export default router;
