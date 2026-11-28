// Status.jsx — "current state of the system" at a glance.
import { useCallback, useEffect, useState } from "react";
import { api } from "../../api";
import Alert from "../../components/Alert";
import { errMsg, fmtTime } from "../../utils";

const Stat = ({ label, value, sub }) => (
  <div className="stat">
    <span className="stat-value">{value}</span>
    <span className="stat-label">{label}</span>
    {sub && <span className="muted small">{sub}</span>}
  </div>
);

export default function Status() {
  const [s, setS] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setS((await api.get("/admin/status")).data);
      setError("");
    } catch (err) {
      setError(errMsg(err, "Couldn't load the status."));
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  if (!s) return <div><h1>System status</h1><Alert type="error">{error}</Alert>{!error && <p>Loading...</p>}</div>;

  const hours = Math.floor(s.uptimeSeconds / 3600);
  const mins = Math.floor((s.uptimeSeconds % 3600) / 60);

  return (
    <div>
      <div className="row between">
        <h1>System status</h1>
        <button type="button" className="btn btn-secondary btn-sm" onClick={load}>
          Refresh
        </button>
      </div>
      <Alert type="error">{error}</Alert>

      <div className="stats">
        <Stat label="Users" value={s.users} sub={`${s.usersWith2FA} with 2FA`} />
        <Stat label="Records" value={s.records} />
        <Stat label="Backups stored" value={s.backups} />
        <Stat label="Public keys" value={s.publicKeys} />
        <Stat label="Audit events" value={s.auditEvents} />
      </div>

      <div className="stack">
        <section className="panel">
          <h2>Users by role</h2>
          <div className="badges">
            {s.roleCounts.map((r) => (
              <span key={r.name} className="badge">
                {r.name}: {r.users}
              </span>
            ))}
          </div>
        </section>

        <section className="panel">
          <h2>Health</h2>
          <dl className="facts">
            <div>
              <dt>Audit trail integrity</dt>
              <dd>
                {s.auditChain.ok ? (
                  <span className="badge badge-ok">Intact ({s.auditChain.checked} entries checked)</span>
                ) : (
                  <span className="badge badge-bad">Broken at entry {s.auditChain.brokenAt}</span>
                )}
              </dd>
            </div>
            <div>
              <dt>Last backup</dt>
              <dd>
                {s.lastBackup
                  ? `#${s.lastBackup.id}, ${fmtTime(s.lastBackup.created_at)} (${s.lastBackup.trigger}, by ${s.lastBackup.created_by})`
                  : "None yet"}
              </dd>
            </div>
            <div>
              <dt>Automatic backups</dt>
              <dd>{s.settings.backup_interval_minutes ? `every ${s.settings.backup_interval_minutes} minutes` : "off"}</dd>
            </div>
            <div>
              <dt>Lockout rule</dt>
              <dd>
                {s.settings.max_failed_logins} wrong passwords, locked for {s.settings.lock_minutes} minutes
              </dd>
            </div>
            <div>
              <dt>Environment</dt>
              <dd>{s.environment}</dd>
            </div>
            <div>
              <dt>Server time / uptime</dt>
              <dd>
                {fmtTime(s.serverTime)} / {hours}h {mins}m
              </dd>
            </div>
          </dl>
        </section>
      </div>
    </div>
  );
}
