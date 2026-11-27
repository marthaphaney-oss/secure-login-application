import { useState } from "react";
import { getTheme, setTheme } from "../theme";

export default function ThemeToggle({ className = "" }) {
  const [theme, setLocal] = useState(getTheme());
  const next = theme === "dark" ? "light" : "dark";

  return (
    <button
      type="button"
      className={`btn btn-secondary btn-sm ${className}`}
      onClick={() => {
        setTheme(next);
        setLocal(next);
      }}
    >
      Switch to {next} theme
    </button>
  );
}
