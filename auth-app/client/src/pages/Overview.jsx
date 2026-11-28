// Overview.jsx — the home page after sign-in.
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { CAPABILITIES } from "../auth/roles";
import Alert from "../components/Alert";

export default function Overview() {
  const { me } = useAuth();
  const roles = me.roles || [];
  const remaining = me.backupCodesRemaining;
  const lowCodes = me.totpEnabled && remaining !== undefined && remaining <= 3;

  return (
    <div>
      <h1>Welcome back, {me.username}</h1>

      {lowCodes && (
        <Alert type="error">
          {remaining === 0
            ? "You have no backup codes left."
            : `You have ${remaining} backup code${remaining === 1 ? "" : "s"} left.`}{" "}
          <Link to="/security">Replace them in Security</Link>.
        </Alert>
      )}

      <div className="stack">
        <section className="panel">
          <h2>Your access</h2>
          <div className="badges">
            {roles.map((role) => (
              <span key={role} className="badge">
                {role}
              </span>
            ))}
          </div>
        </section>

        <section className="panel">
          <h2>What your roles allow</h2>
          <ul className="plain-list">
            {[...new Set(roles.flatMap((r) => CAPABILITIES[r] || []))].map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </section>

        <section className="panel">
          <h2>Account security</h2>
          <dl className="facts">
            <div>
              <dt>Password</dt>
              <dd>Stored as an Argon2id hash</dd>
            </div>
            <div>
              <dt>Two-factor authentication</dt>
              <dd>
                {me.totpEnabled ? (
                  <span className="badge badge-ok">On</span>
                ) : (
                  <>
                    Off · <Link to="/security">Turn on</Link>
                  </>
                )}
              </dd>
            </div>
            {me.totpEnabled && remaining !== undefined && (
              <div>
                <dt>Backup codes left</dt>
                <dd>{remaining}</dd>
              </div>
            )}
          </dl>
        </section>
      </div>
    </div>
  );
}
