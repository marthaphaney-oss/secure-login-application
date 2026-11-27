// TwoFactor.jsx — step 2 of sign-in: authenticator code, or a backup code.
import { useState } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import Alert from "../components/Alert";
import AuthShell from "../components/AuthShell";
import Field from "../components/Field";
import { cleanBackup, digitsOnly, errMsg } from "../utils";

export default function TwoFactor() {
  const { me, pendingId, verify2fa, cancel2fa } = useAuth();
  const [useBackup, setUseBackup] = useState(false);
  const [code, setCode] = useState("");
  const [backup, setBackup] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  if (me) return <Navigate to="/" replace />;
  if (!pendingId) return <Navigate to="/login" replace />; // nothing to verify

  const ready = useBackup ? backup.length === 10 : code.length === 6;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await verify2fa(useBackup ? { backupCode: backup } : { token: code });
    } catch (err) {
      setError(errMsg(err, "That code didn't work. Try again."));
      setBusy(false);
    }
  };

  const switchMode = () => {
    setUseBackup(!useBackup);
    setCode("");
    setBackup("");
    setError("");
  };

  return (
    <AuthShell
      title="Enter your code"
      intro={
        useBackup
          ? "Enter one of your backup codes. Each one works once."
          : "Open your authenticator app and enter the 6-digit code."
      }
    >
      <Alert type="error">{error}</Alert>
      <form onSubmit={handleSubmit}>
        {useBackup ? (
          <Field label="Backup code">
            <input
              key="backup"
              className="code-input is-backup"
              value={backup}
              onChange={(e) => setBackup(cleanBackup(e.target.value))}
              placeholder="XXXXXXXXXX"
              autoComplete="off"
              autoFocus
            />
          </Field>
        ) : (
          <Field label="6-digit code">
            <input
              key="totp"
              className="code-input"
              value={code}
              onChange={(e) => setCode(digitsOnly(e.target.value))}
              placeholder="000000"
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
            />
          </Field>
        )}
        <button type="submit" className="btn btn-block" disabled={busy || !ready}>
          {busy ? "Verifying..." : "Verify"}
        </button>
      </form>

      <div className="stack" style={{ marginTop: "1.5rem" }}>
        <p>
          <button type="button" className="btn-link" onClick={switchMode}>
            {useBackup ? "Use my authenticator app instead" : "Use a backup code instead"}
          </button>
        </p>
        <p>
          <button type="button" className="btn-link" onClick={cancel2fa}>
            Back to sign in
          </button>
        </p>
      </div>
    </AuthShell>
  );
}
