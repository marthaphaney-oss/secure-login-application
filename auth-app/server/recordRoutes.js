// recordRoutes.js — /api/records: the data the system exists to hold.
//
// Who may do what (this is the "authorization" demo):
//   add     any signed-in user
//   view    inputer: only their own   |  manager, admin, administrator: all
//   modify  the owner, or a manager / administrator
//   delete  admin or administrator
import express from "express";
import db from "./db.js";
import { logEvent } from "./audit.js";
import { HttpError, asyncHandler } from "./http.js";
import { authenticate, hasRole } from "./middleware.js";
import * as v from "./validate.js";

const router = express.Router();
router.use(authenticate);

const note = (req, action, target, detail = "") =>
  logEvent({ actor: req.user.username, action, target, detail, ip: req.ip });
const seesAll = (user) => user.roles.some((r) => ["manager", "admin", "administrator"].includes(r));

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const rows = seesAll(req.user)
      ? db.prepare("SELECT * FROM records ORDER BY id DESC").all()
      : db.prepare("SELECT * FROM records WHERE created_by = ? ORDER BY id DESC").all(req.user.username);
    res.json(rows);
  })
);

router.post(
  "/",
  asyncHandler(async (req, res) => {
    const { title, body } = v.recordInput(v.body(req));
    const info = db
      .prepare("INSERT INTO records (title, body, created_by, created_at) VALUES (?, ?, ?, ?)")
      .run(title, body, req.user.username, Date.now());
    note(req, "record_created", `record #${info.lastInsertRowid}`, title);
    res.json({ ok: true, id: Number(info.lastInsertRowid) });
  })
);

router.put(
  "/:id",
  asyncHandler(async (req, res) => {
    const id = v.numId(req.params.id, "record id");
    const row = db.prepare("SELECT * FROM records WHERE id = ?").get(id);
    if (!row) throw new HttpError(404, "Record not found");
    const isOwner = row.created_by === req.user.username;
    if (!isOwner && !req.user.roles.some((r) => ["manager", "administrator"].includes(r)))
      throw new HttpError(403, "Forbidden");
    const { title, body } = v.recordInput(v.body(req));
    db.prepare("UPDATE records SET title = ?, body = ?, updated_by = ?, updated_at = ? WHERE id = ?").run(
      title, body, req.user.username, Date.now(), id
    );
    note(req, "record_updated", `record #${id}`, title);
    res.json({ ok: true });
  })
);

router.delete(
  "/:id",
  hasRole("admin", "administrator"),
  asyncHandler(async (req, res) => {
    const id = v.numId(req.params.id, "record id");
    const row = db.prepare("SELECT title FROM records WHERE id = ?").get(id);
    if (!row) throw new HttpError(404, "Record not found");
    db.prepare("DELETE FROM records WHERE id = ?").run(id);
    note(req, "record_deleted", `record #${id}`, row.title);
    res.json({ ok: true });
  })
);

export default router;
