// Backups.jsx — take backups, download them (optionally PGP-encrypted), restore.
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../api";
import Alert from "../../components/Alert";
import ConfirmDialog from "../../components/ConfirmDialog";
import { downloadFromApi, errMsg, fmtTime, useNotice } from "../../utils";

export default function Backups() {
  const note = useNotice();
  const [backups, setBackups] = useState([]);
  const [keys, setKeys] = useState([]);
  const [keyId, setKeyId] = useState("");
  const [toRestore, setToRestore] = useState(null); // { backupId } or { backup, label }
  const [result, setResult] = useState(null);
  const fileRef = useRef(null);

  const load = useCallback(async () => {
    try {
      const [b, k] = await Promise.all([api.get("/admin/backups"), api.get("/keys")]);
      setBackups(b.data);
      setKeys(k.data);
    } catch (err) {
      note.fail(errMsg(err, "Couldn't load backups."));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const backupNow = async () => {
    try {
      const { data } = await api.post("/admin/backups");
      note.ok(`Backup #${data.id} created: ${data.summary.users} users, ${data.summary.records} records.`);
      setResult(null);
      load();
    } catch (err) {
      note.fail(errMsg(err, "Couldn't create the backup."));
    }
  };

  const download = async (b) => {
    try {
      const q = keyId ? `?keyId=${keyId}` : "";
      await downloadFromApi(api, `/admin/backups/${b.id}/download${q}`, `backup-${b.id}.json`);
      note.ok(keyId ? "Downloaded, encrypted to the chosen key." : "Downloaded (NOT encrypted).");
    } catch (err) {
      note.fail(errMsg(err, "Couldn't download the backup."));
    }
  };

  const restore = async () => {
    const what = toRestore;
    setToRestore(null);
    try {
      const { data } = await api.post("/admin/restore", what.backupId ? { backupId: what.backupId } : { backup: what.backup });
      setResult(data);
      note.ok("Restore finished.");
      load();
    } catch (err) {
      note.fail(errMsg(err, "Couldn't restore."));
    }
  };

  const pickFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const backup = JSON.parse(await file.text());
      setToRestore({ backup, label: `the file ${file.name}` });
    } catch {
      note.fail("That file is not a readable backup. (Encrypted .asc files must be decrypted first.)");
    }
    e.target.value = "";
  };

  return (
    <div>
      <h1>Backup and restore</h1>
      <Alert type="success">{note.msg}</Alert>
      <Alert type="error">{note.error}</Alert>

      <div className="stack">
        <section className="panel">
          <h2>Back up now</h2>
          <p className="muted">
            A backup holds the settings, roles, users and records. Automatic backups follow the schedule in Settings.
          </p>
          <button type="button" className="btn" onClick={backupNow}>
            Create backup
          </button>
        </section>

        <section className="panel">
          <h2>Stored backups</h2>
          <div className="field" style={{ maxWidth: "26rem" }}>
            <label htmlFor="enc-key">Encrypt downloads to this public key</label>
            <select id="enc-key" value={keyId} onChange={(e) => setKeyId(e.target.value)}>
              <option value="">No encryption (plain file)</option>
              {keys.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.owner} ({k.fingerprint.slice(-8)})
                </option>
              ))}
            </select>
            <p className="hint">Only the owner of the matching private key (in Kleopatra) can open an encrypted file.</p>
          </div>

          {backups.length === 0 ? (
            <p>No backups yet.</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>When</th>
                    <th>By</th>
                    <th>Type</th>
                    <th>Contents</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {backups.map((b) => (
                    <tr key={b.id}>
                      <td>{b.id}</td>
                      <td>{fmtTime(b.created_at)}</td>
                      <td>{b.created_by}</td>
                      <td>{b.trigger}</td>
                      <td>
                        {b.summary.users} users, {b.summary.records} records
                      </td>
                      <td>
                        <div className="row">
                          <button type="button" className="btn btn-secondary btn-sm" onClick={() => download(b)}>
                            Download
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => setToRestore({ backupId: b.id, label: `backup #${b.id}` })}
                          >
                            Restore
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="panel">
          <h2>Restore from a file</h2>
          <p className="muted">
            Use this after the service restarted and lost its stored backups. Choose a plain <code>.json</code> backup
            you downloaded earlier.
          </p>
          <input ref={fileRef} type="file" accept=".json,application/json" onChange={pickFile} aria-label="Backup file" />
        </section>

        {result && (
          <section className="panel">
            <h2>Restore result</h2>
            <dl className="facts">
              <div>
                <dt>Roles restored for</dt>
                <dd>{result.restoredRoles.length ? result.restoredRoles.join(", ") : "nobody (already the same)"}</dd>
              </div>
              <div>
                <dt>Users in the backup that no longer exist</dt>
                <dd>{result.missingUsers.length ? result.missingUsers.join(", ") : "none"}</dd>
              </div>
              <div>
                <dt>Your own roles</dt>
                <dd>{result.skippedSelf ? "left unchanged on purpose" : "not in the backup"}</dd>
              </div>
              <div>
                <dt>Safety backup of the state before restoring</dt>
                <dd>#{result.safetyBackupId}</dd>
              </div>
            </dl>
          </section>
        )}
      </div>

      <ConfirmDialog
        open={!!toRestore}
        title={`Restore ${toRestore?.label ?? ""}?`}
        confirmLabel="Restore"
        onConfirm={restore}
        onCancel={() => setToRestore(null)}
      >
        This brings back the settings and each user's roles. Users and records are not changed, and nobody is added or
        removed. A safety backup is taken first.
      </ConfirmDialog>
    </div>
  );
}
