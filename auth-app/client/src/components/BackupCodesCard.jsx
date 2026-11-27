// BackupCodesCard.jsx — shows the 10 recovery codes ONCE after they are created.
// The server only keeps hashes, so after the user dismisses this they are gone.
import { useAuth } from "../auth/AuthContext";

export default function BackupCodesCard({ notify }) {
  const { me, backupCodes, setBackupCodes } = useAuth();
  if (!backupCodes) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(backupCodes.join("\n"));
      notify.ok("Backup codes copied.");
    } catch {
      notify.fail("Couldn't copy. Select the codes and copy them by hand.");
    }
  };

  const download = () => {
    const text =
      `SecureLogin backup codes for ${me.username}\n` +
      "Each code works once. Keep this file somewhere safe.\n\n" +
      backupCodes.join("\n") +
      "\n";
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "backup-codes.txt";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="panel" style={{ marginBottom: "1.5rem" }}>
      <h2>Save your backup codes</h2>
      <p>
        Each code works once if you lose your authenticator app.{" "}
        <strong>They can't be shown again.</strong>
      </p>
      <ul className="codes" aria-label="Backup codes">
        {backupCodes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="row">
        <button type="button" className="btn btn-secondary" onClick={copy}>
          Copy
        </button>
        <button type="button" className="btn btn-secondary" onClick={download}>
          Download
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            setBackupCodes(null);
            notify.clear();
          }}
        >
          I've saved them
        </button>
      </div>
    </section>
  );
}
