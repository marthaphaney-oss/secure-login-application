// Reports.jsx — every user with salt and hash, the pepper, and a live demo of
// how salting and peppering work. Administrator only; every view is logged.
import { useEffect, useState } from "react";
import { api } from "../../api";
import Alert from "../../components/Alert";
import Field from "../../components/Field";
import { csvCell, errMsg, saveFile } from "../../utils";

export default function Reports() {
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");
  const [demoPw, setDemoPw] = useState("");
  const [demo, setDemo] = useState(null);

  useEffect(() => {
    api
      .get("/admin/reports/users")
      .then(({ data }) => setReport(data))
      .catch((err) => setError(errMsg(err, "Couldn't load the report.")));
  }, []);

  const runDemo = async (e) => {
    e.preventDefault();
    try {
      setDemo((await api.post("/admin/reports/hash-demo", { password: demoPw })).data);
      setError("");
    } catch (err) {
      setError(errMsg(err, "Couldn't run the demo."));
    }
  };

  const downloadCsv = () => {
    const rows = [["username", "roles", "algorithm", "salt", "hash"]];
    for (const u of report.users) rows.push([u.username, u.roles.join(" "), u.algorithm, u.salt, u.hash]);
    saveFile(rows.map((r) => r.map(csvCell).join(",")).join("\n"), "users-report.csv", "text/csv");
  };

  return (
    <div>
      <h1>Reports</h1>
      <Alert type="error">{error}</Alert>
      {!report ? (
        !error && <p>Loading...</p>
      ) : (
        <div className="stack">
          <section className="panel">
            <h2>How passwords are protected</h2>
            <p className="muted">
              Each password is first mixed with the <strong>pepper</strong>, a secret kept in the server settings,
              not in the database. The result is then hashed with Argon2id, which adds a random{" "}
              <strong>salt</strong> for every user. The salt is stored next to the hash. The pepper is not.
            </p>
            <dl className="facts">
              <div>
                <dt>Method</dt>
                <dd>{report.pepper.method}</dd>
              </div>
              <div>
                <dt>Pepper</dt>
                <dd>
                  {report.pepper.shown ? (
                    <code className="mono wrap">{report.pepper.value}</code>
                  ) : (
                    <>Hidden. Fingerprint <code className="mono">{report.pepper.fingerprint}</code> ({report.pepper.length} characters)</>
                  )}
                </dd>
              </div>
            </dl>
            {!report.pepper.shown && (
              <p className="muted small">
                To show the pepper itself for a demonstration, set <code>SHOW_PEPPER=true</code> in the server settings.
                Turn it off again afterwards: the pepper is a secret.
              </p>
            )}
          </section>

          <section className="panel">
            <div className="row between">
              <h2 style={{ margin: 0 }}>Users, salts and hashes</h2>
              <button type="button" className="btn btn-secondary btn-sm" onClick={downloadCsv}>
                Download CSV
              </button>
            </div>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>User</th>
                    <th>Roles</th>
                    <th>Salt</th>
                    <th>Hash</th>
                  </tr>
                </thead>
                <tbody>
                  {report.users.map((u) => (
                    <tr key={u.id}>
                      <td>{u.username}</td>
                      <td>{u.roles.join(", ")}</td>
                      <td className="mono wrap">{u.salt}</td>
                      <td className="mono wrap">{u.hash}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="panel">
            <h2>Salt and pepper demo</h2>
            <p className="muted">
              Type any password. It is hashed twice, and nothing is stored. Same password, different salt, completely
              different hash.
            </p>
            <form onSubmit={runDemo} className="row" style={{ alignItems: "end" }}>
              <Field label="Demo password">
                <input value={demoPw} onChange={(e) => setDemoPw(e.target.value)} required />
              </Field>
              <button type="submit" className="btn" style={{ marginBottom: "1.25rem" }}>
                Hash it twice
              </button>
            </form>
            {demo && (
              <ol className="log mono">
                <li>Password received ({demo.passwordLength} characters). It will not be stored.</li>
                <li>
                  Pepper applied: HMAC-SHA256(pepper, password) = <span className="wrap">{demo.hmacOfPassword}</span>
                  {demo.pepperShown ? ` (pepper: ${demo.pepper})` : ` (pepper fingerprint ${demo.pepperFingerprint})`}
                </li>
                {demo.runs.map((r, i) => (
                  <li key={i}>
                    Argon2id run {i + 1}: salt <span className="wrap">{r.salt}</span> gives hash{" "}
                    <span className="wrap">{r.hash}</span>
                  </li>
                ))}
                <li>
                  Salts differ: {String(demo.saltsDiffer)}. Hashes differ: {String(demo.hashesDiffer)}. Someone with
                  the database but without the pepper cannot even start guessing passwords.
                </li>
              </ol>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
