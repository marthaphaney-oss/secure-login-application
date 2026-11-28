// PublicKeys.jsx — the public-key page. Upload your PUBLIC PGP key (made in
// Kleopatra) and see everyone's. Backups can then be encrypted to a key here.
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";
import { useAuth } from "../auth/AuthContext";
import Alert from "../components/Alert";
import Field from "../components/Field";
import { errMsg, fmtTime, saveFile, useNotice } from "../utils";

export default function PublicKeys() {
  const { me } = useAuth();
  const note = useNotice();
  const [keys, setKeys] = useState([]);
  const [armored, setArmored] = useState("");
  const fileRef = useRef(null);

  const load = useCallback(async () => {
    try {
      setKeys((await api.get("/keys")).data);
    } catch (err) {
      note.fail(errMsg(err, "Couldn't load the keys."));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const upload = async (e) => {
    e.preventDefault();
    try {
      const { data } = await api.post("/keys", { armored });
      setArmored("");
      if (fileRef.current) fileRef.current.value = "";
      note.ok(`Key uploaded. Fingerprint ${data.fingerprint}`);
      load();
    } catch (err) {
      note.fail(errMsg(err, "Couldn't upload that key."));
    }
  };

  const remove = async () => {
    try {
      await api.delete("/keys/mine");
      note.ok("Your key was removed.");
      load();
    } catch (err) {
      note.fail(errMsg(err, "Couldn't remove your key."));
    }
  };

  const mine = keys.find((k) => k.owner === me.username);

  return (
    <div>
      <h1>Public keys</h1>
      <Alert type="success">{note.msg}</Alert>
      <Alert type="error">{note.error}</Alert>

      <div className="stack">
        <section className="panel">
          <h2>Upload your public key</h2>
          <p className="muted">
            In Kleopatra: make a key pair (File, New key pair), right-click your key, choose Export, and open the
            exported <code>.asc</code> file here. Only upload the <strong>public</strong> key. Your private key stays
            on your computer and is what opens encrypted backups.
          </p>
          <form onSubmit={upload}>
            <Field label="Key file (.asc)">
              <input
                ref={fileRef}
                type="file"
                accept=".asc,.txt,.pgp,.gpg"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (file) setArmored(await file.text());
                }}
              />
            </Field>
            <Field label="Or paste it" hint="It starts with -----BEGIN PGP PUBLIC KEY BLOCK-----">
              <textarea rows={5} className="mono" value={armored} onChange={(e) => setArmored(e.target.value)} />
            </Field>
            <div className="row">
              <button type="submit" className="btn" disabled={!armored.trim()}>
                {mine ? "Replace my key" : "Upload key"}
              </button>
              {mine && (
                <button type="button" className="btn btn-danger" onClick={remove}>
                  Remove my key
                </button>
              )}
            </div>
          </form>
        </section>

        <section className="panel">
          <h2>Everyone's public keys</h2>
          {keys.length === 0 ? (
            <p>No keys uploaded yet.</p>
          ) : (
            <ul className="user-list">
              {keys.map((k) => (
                <li key={k.id}>
                  <div>
                    <strong>{k.owner}</strong>
                    <p className="muted small" style={{ whiteSpace: "pre-line" }}>
                      {k.identities}
                    </p>
                    <p className="mono small">{k.fingerprint}</p>
                    <p className="muted small">Uploaded {fmtTime(k.created_at)}</p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => saveFile(k.armored, `${k.owner}-${k.fingerprint.slice(-8)}.asc`)}
                  >
                    Download
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
