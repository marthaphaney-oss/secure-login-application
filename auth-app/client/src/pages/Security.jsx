// Security.jsx — the Security page. It owns the messages for this page
// and hands a small `notify` helper to the pieces below it.
import { useMemo, useState } from "react";
import { useAuth } from "../auth/AuthContext";
import Alert from "../components/Alert";
import BackupCodesCard from "../components/BackupCodesCard";
import ManageTwoFactor from "../components/ManageTwoFactor";
import TwoFactorSetup from "../components/TwoFactorSetup";

export default function Security() {
  const { me } = useAuth();
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const notify = useMemo(
    () => ({
      ok: (text) => {
        setError("");
        setMsg(text);
      },
      fail: (text) => {
        setMsg("");
        setError(text);
      },
      clear: () => {
        setMsg("");
        setError("");
      },
    }),
    []
  );

  return (
    <div>
      <h1>Security</h1>
      <Alert type="success">{msg}</Alert>
      <Alert type="error">{error}</Alert>

      <BackupCodesCard notify={notify} />

      <section className="panel">
        <h2>Two-factor authentication</h2>
        {me.totpEnabled ? (
          <ManageTwoFactor notify={notify} />
        ) : (
          <TwoFactorSetup notify={notify} />
        )}
      </section>
    </div>
  );
}
