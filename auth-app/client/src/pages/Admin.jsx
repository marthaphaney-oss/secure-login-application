// Admin.jsx — add users (managers) and list / delete users (admins).
import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { useAuth } from "../auth/AuthContext";
import { ADMIN_ROLES, MANAGER_ROLES, hasAny } from "../auth/roles";
import Alert from "../components/Alert";
import ConfirmDialog from "../components/ConfirmDialog";
import Field from "../components/Field";
import { errMsg } from "../utils";
import PasswordInput from "../components/PasswordInput";

function AddUserPanel({ onDone, onMessage, onError }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    try {
      await api.post("/users", { username, password });
      onMessage(`Added ${username}.`);
      setUsername("");
      setPassword("");
      onDone();
    } catch (err) {
      onError(errMsg(err, "Couldn't add that user. Try again."));
    }
  };

  return (
    <section className="panel">
      <h2>Add an inputer</h2>
      <form onSubmit={submit}>
        <Field label="Username">
          <input value={username} onChange={(e) => setUsername(e.target.value)} required />
        </Field>
        <Field label="Password" hint="At least 8 characters.">
          <PasswordInput
            
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </Field>
        <button type="submit" className="btn">
          Add inputer
        </button>
      </form>
    </section>
  );
}

function UsersPanel({ users, me, onRefresh, onDelete }) {
  return (
    <section className="panel">
      <div className="row" style={{ justifyContent: "space-between", marginBottom: "1rem" }}>
        <h2 style={{ margin: 0 }}>Users</h2>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onRefresh}>
          Refresh
        </button>
      </div>
      {users.length === 0 ? (
        <p>No users to show yet.</p>
      ) : (
        <ul className="user-list">
          {users.map((u) => (
            <li key={u.id}>
              <div>
                <strong>{u.username}</strong>
                <div className="badges">
                  {(Array.isArray(u.roles) && u.roles.length ? u.roles : ["no role"]).map(
                    (r) => (
                      <span key={r} className="badge">
                        {r}
                      </span>
                    )
                  )}
                </div>
              </div>
              {u.username !== me.username && (
                <button type="button" className="btn btn-danger btn-sm" onClick={() => onDelete(u)}>
                  Delete
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function Admin() {
  const { me } = useAuth();
  const canAddUsers = hasAny(me.roles, MANAGER_ROLES);
  const canManageUsers = hasAny(me.roles, ADMIN_ROLES);

  const [users, setUsers] = useState([]);
  const [toDelete, setToDelete] = useState(null); // the user waiting for confirmation
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const fetchUsers = useCallback(async () => {
    if (!canManageUsers) return;
    try {
      const { data } = await api.get("/users");
      setUsers(data);
    } catch (err) {
      setError(errMsg(err, "Couldn't load users. Try refreshing."));
    }
  }, [canManageUsers]);

  // Load the list when the page opens
  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  const ok = (text) => {
    setError("");
    setMsg(text);
  };
  const fail = (text) => {
    setMsg("");
    setError(text);
  };

  const confirmDelete = async () => {
    const user = toDelete;
    setToDelete(null);
    try {
      await api.delete(`/users/${user.id}`);
      ok(`Deleted ${user.username}.`);
      fetchUsers();
    } catch (err) {
      fail(errMsg(err, "Couldn't delete that user. Try again."));
    }
  };

  return (
    <div>
      <h1>Admin</h1>
      <Alert type="success">{msg}</Alert>
      <Alert type="error">{error}</Alert>

      <div className="grid-2">
        {canAddUsers && <AddUserPanel onDone={fetchUsers} onMessage={ok} onError={fail} />}
        {canManageUsers && (
          <UsersPanel users={users} me={me} onRefresh={fetchUsers} onDelete={setToDelete} />
        )}
      </div>

      <ConfirmDialog
        open={!!toDelete}
        title={`Delete ${toDelete?.username ?? ""}?`}
        confirmLabel="Delete user"
        onConfirm={confirmDelete}
        onCancel={() => setToDelete(null)}
      >
        This removes the account and signs it out everywhere. You can't undo it.
      </ConfirmDialog>
    </div>
  );
}
