// AuthShell.jsx — the two-column frame shared by the sign-in and 2FA screens.
import Brand from "./Brand";
import KeyArt from "./KeyArt";
import ThemeToggle from "./ThemeToggle";

export default function AuthShell({ title, intro, children }) {
  return (
    <div className="auth">
      <section className="auth-brand">
        <Brand />
        <div className="brand-body">
          <h1>A sign-in built the careful way.</h1>
          <ul>
            <li>Passwords are hashed with Argon2id.</li>
            <li>Sign-in can require a code from your phone.</li>
            <li>Backup codes get you in if you lose that phone.</li>
          </ul>
        </div>
        <KeyArt />
      </section>

      <main className="auth-main">
        <ThemeToggle className="auth-theme" />
        <div className="auth-card">
          <h1>{title}</h1>
          {intro && <p>{intro}</p>}
          {children}
        </div>
      </main>
    </div>
  );
}
