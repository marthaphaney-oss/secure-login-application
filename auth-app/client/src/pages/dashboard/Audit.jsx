// Audit.jsx — the tamper-evident log of what happened, and who did it.
import { useCallback, useEffect, useState } from "react";
import { api } from "../../api";
import Alert from "../../components/Alert";
import { errMsg, fmtTime } from "../../utils";

const PAGE = 50;

export default function Audit() {
  const [data, setData] = useState({ total: 0, events: [] });
  const [page, setPage] = useState(0);
  const [filter, setFilter] = useState("");
  const [check, setCheck] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setData((await api.get(`/admin/audit?limit=${PAGE}&offset=${page * PAGE}`)).data);
      setError("");
    } catch (err) {
      setError(errMsg(err, "Couldn't load the audit trail."));
    }
  }, [page]);
  useEffect(() => {
    load();
  }, [load]);

  const verify = async () => {
    try {
      setCheck((await api.get("/admin/audit/verify")).data);
    } catch (err) {
      setError(errMsg(err, "Couldn't verify the log."));
    }
  };

  const shown = data.events.filter((e) =>
    `${e.actor} ${e.action} ${e.target} ${e.detail}`.toLowerCase().includes(filter.toLowerCase())
  );
  const pages = Math.max(1, Math.ceil(data.total / PAGE));

  return (
    <div>
      <h1>Audit trail</h1>
      <Alert type="error">{error}</Alert>
      <p className="muted">
        Every important action is written to a separate database that cannot be edited through the app. Each entry
        contains a fingerprint of the one before it, so changing history is detectable.
      </p>

      <div className="row" style={{ margin: "1rem 0" }}>
        <button type="button" className="btn" onClick={verify}>
          Verify integrity
        </button>
        {check &&
          (check.ok ? (
            <span className="badge badge-ok">Intact: {check.checked} entries checked</span>
          ) : (
            <span className="badge badge-bad">Tampering detected at entry {check.brokenAt}</span>
          ))}
        <button type="button" className="btn btn-secondary btn-sm" onClick={load}>
          Refresh
        </button>
        <input
          type="search"
          placeholder="Filter this page"
          aria-label="Filter this page"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          style={{ maxWidth: "16rem" }}
        />
      </div>

      <section className="panel">
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>#</th>
                <th>When</th>
                <th>Who</th>
                <th>Action</th>
                <th>Target</th>
                <th>Detail</th>
                <th>From</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((e) => (
                <tr key={e.id}>
                  <td>{e.id}</td>
                  <td>{fmtTime(e.ts)}</td>
                  <td>{e.actor}</td>
                  <td>
                    <code>{e.action}</code>
                  </td>
                  <td>{e.target}</td>
                  <td className="wrap">{e.detail}</td>
                  <td className="mono">{e.ip}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="row between" style={{ marginTop: "1rem" }}>
          <span className="muted small">
            Page {page + 1} of {pages} ({data.total} entries, newest first)
          </span>
          <div className="row">
            <button type="button" className="btn btn-secondary btn-sm" disabled={page === 0} onClick={() => setPage(page - 1)}>
              Newer
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={page + 1 >= pages}
              onClick={() => setPage(page + 1)}
            >
              Older
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
