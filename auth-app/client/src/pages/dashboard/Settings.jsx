// Settings.jsx — system settings. A restore can bring these back.
import { useEffect, useState } from "react";
import { api } from "../../api";
import Alert from "../../components/Alert";
import Field from "../../components/Field";
import { errMsg, useNotice } from "../../utils";

export default function Settings() {
  const note = useNotice();
  const [defs, setDefs] = useState(null);
  const [values, setValues] = useState({});

  useEffect(() => {
    api
      .get("/admin/settings")
      .then(({ data }) => {
        setDefs(data.definitions);
        setValues(data.values);
      })
      .catch((err) => note.fail(errMsg(err, "Couldn't load settings.")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const save = async (e) => {
    e.preventDefault();
    try {
      const { data } = await api.put("/admin/settings", values);
      setValues(data.values);
      note.ok("Settings saved. The change is in the audit trail.");
    } catch (err) {
      note.fail(errMsg(err, "Couldn't save the settings."));
    }
  };

  return (
    <div>
      <h1>Settings</h1>
      <Alert type="success">{note.msg}</Alert>
      <Alert type="error">{note.error}</Alert>
      {defs && (
        <section className="panel">
          <form onSubmit={save}>
            {Object.entries(defs).map(([key, d]) => (
              <Field key={key} label={d.label} hint={`From ${d.min} to ${d.max}.`}>
                <input
                  type="number"
                  min={d.min}
                  max={d.max}
                  value={values[key] ?? ""}
                  onChange={(e) => setValues({ ...values, [key]: e.target.value === "" ? "" : Number(e.target.value) })}
                  style={{ maxWidth: "12rem" }}
                  required
                />
              </Field>
            ))}
            <button type="submit" className="btn">
              Save settings
            </button>
          </form>
        </section>
      )}
    </div>
  );
}
