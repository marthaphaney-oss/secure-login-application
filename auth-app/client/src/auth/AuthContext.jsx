// AuthContext.jsx — everything about "who is logged in" lives here.
// Any component can call useAuth() instead of passing props around.
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api } from "../api";

const AuthContext = createContext(null);

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}

// The server answers 401 for two different things: "your session is gone" and
// "that code was wrong". Only the first one should log you out.
const SESSION_GONE = ["Not authenticated", "Session expired"];

export function AuthProvider({ children }) {
  const [me, setMe] = useState(null);
  const [loading, setLoading] = useState(true); // true until the first /me answer
  const [pendingId, setPendingId] = useState(null); // login waiting for a 2FA code
  const [backupCodes, setBackupCodes] = useState(null); // shown once, then dropped

  const refresh = useCallback(async () => {
    try {
      const { data } = await api.get("/me");
      setMe(data);
      return data;
    } catch {
      setMe(null);
      return null;
    }
  }, []);

  // On first load, find out whether a session cookie is still valid.
  useEffect(() => {
    refresh().finally(() => setLoading(false));
  }, [refresh]);

  // If ANY request later says the session is gone (expired, logged out in
  // another tab), drop the user. The route guards then send them to /login.
  useEffect(() => {
    const id = api.interceptors.response.use(
      (response) => response,
      (err) => {
        if (
          err.response?.status === 401 &&
          SESSION_GONE.includes(err.response?.data?.error)
        ) {
          setMe(null);
          setBackupCodes(null);
        }
        return Promise.reject(err);
      }
    );
    return () => api.interceptors.response.eject(id);
  }, []);

  const register = (username, password) =>
    api.post("/register", { username, password });

  // Step 1. Returns { requires2FA } so the page knows where to go next.
  const login = async (username, password) => {
    const { data } = await api.post("/login", { username, password });
    if (data.requires2FA) {
      setPendingId(data.pendingId);
      return { requires2FA: true };
    }
    await refresh();
    return { requires2FA: false };
  };

  // Step 2. `factor` is { token } or { backupCode }.
  const verify2fa = async (factor) => {
    await api.post("/login/2fa", { pendingId, ...factor });
    setPendingId(null);
    await refresh();
  };

  const cancel2fa = () => setPendingId(null);

  const logout = async () => {
    try {
      await api.post("/logout");
    } catch (err) {
      console.error(err); // even if the request fails, log out locally
    } finally {
      setMe(null);
      setPendingId(null);
      setBackupCodes(null);
    }
  };

  const value = {
    me,
    loading,
    pendingId,
    backupCodes,
    setBackupCodes,
    refresh,
    register,
    login,
    verify2fa,
    cancel2fa,
    logout,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
