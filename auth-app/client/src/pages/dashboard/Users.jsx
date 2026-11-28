// Users.jsx — add, modify (roles) and delete users, and see who was deleted.
import { useCallback, useEffect, useState } from "react";
import { api } from "../../api";
import { useAuth } from "../../auth/AuthContext";
import Alert from "../../components/Alert";
import ConfirmDialog from "../../components/ConfirmDialog";
import Field from "../../components/Field";
import { errMsg, fmtTime, useNotice } from "../../utils";
import PasswordInput from "../../components/PasswordInput";

const ALL_ROLES = ["inputer", "manager", "admin", "administrator"];

function UserRow({ user, isMe, onSave, onDelete }) {
  const [roles, setRoles] = useState(user.roles);
  const changed = roles.slice().sort().join() !== user.roles.slice().sort().join();
  const toggle = (r) => setRoles(roles.includes(r) ? roles.filter((x) => x !== r) : [...roles, r]);

  return (
    <li>
      <div>
        <strong>{user.username}</strong>
        {isMe && <span className="muted small"> (you)</span>}
        <fieldset className="role-set" disabled={isMe}>
          <legend className="sr-only">Roles of {user.username}</legend>
          {ALL_ROLES.map((r) => (
            <label key={r} className="check">
              <input type="checkbox" checked={roles.includes(r)} onChange={() => toggle(r)} /> {r}
            </label>
          ))}
        </fieldset>
      </div>
      {!isMe && (
        <div className="row">
          <button
            type="button"
            className="btn btn-sm"
            disabled={!changed || roles.length === 0}
            onClick={() => onSave(user, roles)}
          >
            Save roles
          </button>
          <button type="button" className="btn btn-danger btn-sm" onClick={() => onDelete(user)}>
            Delete
          </button>
        </div>
      )}
    </li>
  );
}

export default function Users() {
  const { me } = useAuth();
  const note = useNotice();
  const [users, setUsers] = useState([]);
  const [deleted, setDeleted] = useState([]);
  const [toDelete, setToDelete] = useState(null);
  const [form, setForm] = useState({ username: "", password: "" });

  const load = useCallback(async () => {
    try {
      const [u, d] = await Promise.all([api.get("/users"), api.get("/admin/deleted-users")]);
      setUsers(u.data);
      setDeleted(d.data);
    } catch (err) {
      note.fail(errMsg(err, "Couldn't load users."));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const add = async (e) => {
    e.preventDefault();
    try {
      await api.post("/users", form);
      note.ok(`Added ${form.username}.`);
      setForm({ username: "", password: "" });
      load();
    } catch (err) {
      note.fail(errMsg(err, "Couldn't add that user."));
    }
  };

  const saveRoles = async (user, roles) => {
    try {
      await api.put(`/admin/users/${user.id}/roles`, { roles });
      note.ok(`Roles of ${user.username} are now: ${roles.join(", ")}.`);
      load();
    } catch (err) {
      note.fail(errMsg(err, "Couldn't change the roles."));
    }
  };

  const confirmDelete = async () => {
    const user = toDelete;
    setToDelete(null);
    try {
      await api.delete(`/users/${user.id}`);
      note.ok(`Deleted ${user.username}. A record was kept in the deleted-users database.`);
      load();
    } catch (err) {
      note.fail(errMsg(err, "Couldn't delete that user."));
    }
  };

  return (
    <div>
      <h1>Users and roles</h1>
      <Alert type="success">{note.msg}</Alert>
      <Alert type="error">{note.error}</Alert>

      <div className="stack">
        <section className="panel">
          <h2>Add a user</h2>
          <form onSubmit={add} className="row" style={{ alignItems: "end" }}>
            <Field label="Username">
              <input value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} required />
            </Field>
            <Field label="Password" hint="At least 8 characters.">
              <PasswordInput
                
                autoComplete="new-password"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                required
              />
            </Field>
            <button type="submit" className="btn" style={{ marginBottom: "1.25rem" }}>
              Add user
            </button>
          </form>
          <p className="muted small">New users start as inputers. Give them more roles in the list below.</p>
        </section>

        <section className="panel">
          <h2>All users</h2>
          <p className="muted small">
            Only accounts that have the inputer role alone can be deleted. Change roles first if needed. You cannot
            change your own roles.
          </p>
          <ul className="user-list">
            {users.map((u) => (
              <UserRow
                key={`${u.id}-${u.roles.join()}`}
                user={u}
                isMe={u.username === me.username}
                onSave={saveRoles}
                onDelete={setToDelete}
              />
            ))}
          </ul>
        </section>

        <section className="panel">
          <h2>Deleted accounts (audit database)</h2>
          {deleted.length === 0 ? (
            <p>No accounts have been deleted.</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>User</th>
                    <th>Roles</th>
                    <th>Created</th>
                    <th>Deleted</th>
                    <th>Deleted by</th>
                  </tr>
                </thead>
                <tbody>
                  {deleted.map((d) => (
                    <tr key={d.id}>
                      <td>{d.username}</td>
                      <td>{d.roles.join(", ")}</td>
                      <td>{fmtTime(d.created_at)}</td>
                      <td>{fmtTime(d.deleted_at)}</td>
                      <td>{d.deleted_by}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <ConfirmDialog
        open={!!toDelete}
        title={`Delete ${toDelete?.username ?? ""}?`}
        confirmLabel="Delete user"
        onConfirm={confirmDelete}
        onCancel={() => setToDelete(null)}
      >
        The account is removed and signed out everywhere. A permanent record is kept in the audit database.
      </ConfirmDialog>
    </div>
  );
}
