// TwoFactorSetup.jsx — turn 2FA on: scan a QR code, confirm with a code.
import { useState } from "react";
import { api } from "../api";
import { useAuth } from "../auth/AuthContext";
import { digitsOnly, errMsg } from "../utils";
import Field from "./Field";

export default function TwoFactorSetup({ notify }) {
  const { refresh, setBackupCodes } = useAuth();
  const [setup, setSetup] = useState(null); // { qrDataUrl, otpauth } while setting up
  const [code, setCode] = useState("");

  const start = async () => {
    notify.clear();
    try {
      const { data } = await api.post("/2fa/setup");
      setSetup(data);
    } catch (err) {
      notify.fail(errMsg(err, "Couldn't start 2FA setup. Try again."));
    }
  };

  const cancel = () => {
    setSetup(null);
    setCode("");
    notify.clear();
  };

  const confirm = async () => {
    notify.clear();
    try {
      const { data } = await api.post("/2fa/confirm", { token: code });
      setSetup(null);
      setCode("");
      setBackupCodes(data.backupCodes); // shown ONCE; the server only keeps hashes
      notify.ok("2FA is on. Save your backup codes below.");
      await refresh(); // me.totpEnabled becomes true
    } catch (err) {
      notify.fail(errMsg(err, "Couldn't turn on 2FA. Check the code and try again."));
    }
  };

  if (!setup) {
    return (
      <div>
        <p style={{ marginBottom: "1.25rem" }}>
          Ask for a 6-digit code from your authenticator app each time you sign in.
        </p>
        <button type="button" className="btn" onClick={start}>
          Turn on 2FA
        </button>
      </div>
    );
  }

  return (
    <div>
      <p>Scan this QR code with Google Authenticator, Authy or a similar app.</p>
      <img src={setup.qrDataUrl} alt="QR code for your authenticator app" className="qr" />
      <Field label="6-digit code from the app">
        <input
          inputMode="numeric"
          autoComplete="one-time-code"
          value={code}
          onChange={(e) => setCode(digitsOnly(e.target.value))}
          style={{ maxWidth: "16rem" }}
        />
      </Field>
      <div className="row">
        <button type="button" className="btn" onClick={confirm} disabled={code.length !== 6}>
          Confirm and turn on
        </button>
        <button type="button" className="btn btn-secondary" onClick={cancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}
