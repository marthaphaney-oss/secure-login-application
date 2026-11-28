// Records.jsx — add, modify and delete records. What you can do depends on your role.
import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { useAuth } from "../auth/AuthContext";
import { DELETE_RECORDS, EDIT_ANY_RECORD, SEE_ALL_RECORDS, hasAny } from "../auth/roles";
import Alert from "../components/Alert";
import ConfirmDialog from "../components/ConfirmDialog";
import Field from "../components/Field";
import { errMsg, fmtTime, useNotice } from "../utils";

export default function Records() {
  const { me } = useAuth();
  const note = useNotice();
  const [records, setRecords] = useState([]);
  const [form, setForm] = useState({ title: "", body: "" });
  const [editing, setEditing] = useState(null); // the record being edited, or null
  const [toDelete, setToDelete] = useState(null);

  const seesAll = hasAny(me.roles, SEE_ALL_RECORDS);
  const canDelete = hasAny(me.roles, DELETE_RECORDS);
  const canEdit = (r) => r.created_by === me.username || hasAny(me.roles, EDIT_ANY_RECORD);

  const load = useCallback(async () => {
    try {
      setRecords((await api.get("/records")).data);
    } catch (err) {
      note.fail(errMsg(err, "Couldn't load records."));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const add = async (e) => {
    e.preventDefault();
    try {
      await api.post("/records", form);
      setForm({ title: "", body: "" });
      note.ok("Record added.");
      load();
    } catch (err) {
      note.fail(errMsg(err, "Couldn't add the record."));
    }
  };

  const save = async (e) => {
    e.preventDefault();
    try {
      await api.put(`/records/${editing.id}`, { title: editing.title, body: editing.body });
      setEditing(null);
      note.ok("Record updated.");
      load();
    } catch (err) {
      note.fail(errMsg(err, "Couldn't update the record."));
    }
  };

  const remove = async () => {
    const r = toDelete;
    setToDelete(null);
    try {
      await api.delete(`/records/${r.id}`);
      note.ok(`Deleted "${r.title}".`);
      load();
    } catch (err) {
      note.fail(errMsg(err, "Couldn't delete the record."));
    }
  };

  return (
    <div>
      <h1>Records</h1>
      <Alert type="success">{note.msg}</Alert>
      <Alert type="error">{note.error}</Alert>

      <div className="stack">
        <section className="panel">
          <h2>Add a record</h2>
          <form onSubmit={add}>
            <Field label="Title">
              <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} required />
            </Field>
            <Field label="Details">
              <textarea rows={3} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
            </Field>
            <button type="submit" className="btn">
              Add record
            </button>
          </form>
        </section>

        <section className="panel">
          <h2>{seesAll ? "All records" : "Your records"}</h2>
          {records.length === 0 ? (
            <p>No records yet. Add the first one above.</p>
          ) : (
            <ul className="user-list">
              {records.map((r) => (
                <li key={r.id}>
                  {editing?.id === r.id ? (
                    <form onSubmit={save} style={{ width: "100%" }}>
                      <Field label="Title">
                        <input value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} required />
                      </Field>
                      <Field label="Details">
                        <textarea rows={3} value={editing.body} onChange={(e) => setEditing({ ...editing, body: e.target.value })} />
                      </Field>
                      <div className="row">
                        <button type="submit" className="btn btn-sm">
                          Save changes
                        </button>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditing(null)}>
                          Cancel
                        </button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <div>
                        <strong>{r.title}</strong>
                        {r.body && <p className="muted">{r.body}</p>}
                        <p className="muted small">
                          By {r.created_by}, {fmtTime(r.created_at)}
                          {r.updated_at && ` · edited by ${r.updated_by}, ${fmtTime(r.updated_at)}`}
                        </p>
                      </div>
                      <div className="row">
                        {canEdit(r) && (
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setEditing({ ...r })}>
                            Edit
                          </button>
                        )}
                        {canDelete && (
                          <button type="button" className="btn btn-danger btn-sm" onClick={() => setToDelete(r)}>
                            Delete
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <ConfirmDialog
        open={!!toDelete}
        title={`Delete "${toDelete?.title ?? ""}"?`}
        confirmLabel="Delete record"
        onConfirm={remove}
        onCancel={() => setToDelete(null)}
      >
        The record is removed for everyone. This is written to the audit trail.
      </ConfirmDialog>
    </div>
  );
}
