// Field.jsx — a visible label + input (+ optional hint), wired together for
// screen readers. Usage:  <Field label="Username"><input .../></Field>
import { cloneElement, useId } from "react";

export default function Field({ label, hint, children }) {
  const id = useId();
  const hintId = `${id}-hint`;
  const input = cloneElement(children, {
    id,
    "aria-describedby": hint ? hintId : undefined,
  });

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {input}
      {hint && (
        <p className="hint" id={hintId}>
          {hint}
        </p>
      )}
    </div>
  );
}
