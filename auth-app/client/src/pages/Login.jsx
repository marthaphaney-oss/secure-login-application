// Login.jsx — sign in or create an account.
import { useState } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import Alert from "../components/Alert";
import AuthShell from "../components/AuthShell";
import Field from "../components/Field";
import { errMsg } from "../utils";
import PasswordInput from "../components/PasswordInput";

export default function Login() {
  const { me, pendingId, login, register } = useAuth();
  const [isRegistering, setIsRegistering] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");

  // Already signed in? Go to the app. Waiting for a 2FA code? Go there.
  if (me) return <Navigate to="/" replace />;
  if (pendingId) return <Navigate to="/login/2fa" replace />;

  const clearMessages = () => {
    setError("");
    setMsg("");
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    clearMessages();

    if (isRegistering && password !== confirm) {
      setError("The two passwords don't match.");
      return;
    }

    setBusy(true);
    try {
      if (isRegistering) {
        await register(username, password);
        setMsg("Account created. Sign in to continue.");
        setIsRegistering(false);
      } else {
        await login(username, password); // the guards above redirect on success
      }
      setPassword(""); // don't keep the password in memory longer than needed
      setConfirm("");
    } catch (err) {
      setError(errMsg(err, "Could not sign you in. Try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      title={isRegistering ? "Create your account" : "Sign in"}
      intro={
        isRegistering
          ? "Pick a username and a password you don't use anywhere else."
          : "Enter your username and password."
      }
    >
      <Alert type="error">{error}</Alert>
      <Alert type="success">{msg}</Alert>

      <form onSubmit={handleSubmit}>
        <Field label="Username">
          <input
            autoComplete="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            required
          />
        </Field>
        <Field
          label="Password"
          hint={isRegistering ? "At least 8 characters." : undefined}
        >
          <PasswordInput
            
            autoComplete={isRegistering ? "new-password" : "current-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </Field>
        {isRegistering && (
          <Field label="Confirm password">
            <PasswordInput
              
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              required
            />
          </Field>
        )}
        <button type="submit" className="btn btn-block" disabled={busy}>
          {busy ? "Please wait..." : isRegistering ? "Create account" : "Sign in"}
        </button>
      </form>

      <p style={{ marginTop: "1.5rem" }}>
        <button
          type="button"
          className="btn-link"
          onClick={() => {
            setIsRegistering(!isRegistering);
            clearMessages();
          }}
        >
          {isRegistering ? "Already registered? Sign in" : "New here? Create an account"}
        </button>
      </p>
    </AuthShell>
  );
}
