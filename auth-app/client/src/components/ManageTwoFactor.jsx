// ManageTwoFactor.jsx — shown when 2FA is ON: status, backup codes left,
// and the two sensitive actions (replace backup codes / turn 2FA off).
import { useState } from "react";
import { api } from "../api";
import { useAuth } from "../auth/AuthContext";
import { buildFactor, errMsg } from "../utils";
import Field from "./Field";
import PasswordInput from "./PasswordInput";

export default function ManageTwoFactor({ notify }) {
  const { me, refresh, setBackupCodes } = useAuth();
  const [action, setAction] = useState(null); // null | "regen" | "disable"
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const remaining = me.backupCodesRemaining;

  const close = () => {
    setAction(null);
    setPassword("");
    setCode("");
  };

  const open = (which) => {
    notify.clear();
    setAction(which);
  };

  const submit = async (e) => {
    e.preventDefault();
    notify.clear();
    setBusy(true);
    try {
      const body = { password, ...buildFactor(code) };
      if (action === "disable") {
        await api.post("/2fa/disable", body);
        notify.ok("2FA is off.");
      } else {
        const { data } = await api.post("/2fa/backup-codes", body);
        setBackupCodes(data.backupCodes);
        notify.ok("Backup codes replaced. The old ones no longer work.");
      }
      close();
      await refresh();
    } catch (err) {
      notify.fail(errMsg(err, "That didn't work. Check your password and code."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <dl className="facts" style={{ marginBottom: "1.5rem" }}>
        <div>
          <dt>Status</dt>
          <dd>
            <span className="badge badge-ok">On</span>
          </dd>
        </div>
        {remaining !== undefined && (
          <div>
            <dt>Backup codes left</dt>
            <dd>
              {remaining}
              {remaining <= 3 && " (running low)"}
            </dd>
          </div>
        )}
      </dl>

      {!action ? (
        <div className="row">
          <button type="button" className="btn btn-secondary" onClick={() => open("regen")}>
            Replace backup codes
          </button>
          <button type="button" className="btn btn-danger" onClick={() => open("disable")}>
            Turn off 2FA
          </button>
        </div>
      ) : (
        <form onSubmit={submit}>
          <p style={{ marginBottom: "1.25rem" }}>
            {action === "disable"
              ? "Confirm it's you to turn off 2FA. This also signs you out everywhere else."
              : "Confirm it's you. Your current backup codes will stop working."}
          </p>
          <Field label="Your password">
            <PasswordInput
              
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              style={{ maxWidth: "20rem" }}
              required
            />
          </Field>
          <Field label="Authenticator code or backup code">
            <input
              autoComplete="off"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              style={{ maxWidth: "20rem" }}
              required
            />
          </Field>
          <div className="row">
            <button
              type="submit"
              className={action === "disable" ? "btn btn-danger-solid" : "btn"}
              disabled={busy}
            >
              {busy ? "Please wait..." : action === "disable" ? "Turn off 2FA" : "Replace backup codes"}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                close();
                notify.clear();
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
