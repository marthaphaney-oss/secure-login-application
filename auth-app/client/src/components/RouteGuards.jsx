// RouteGuards.jsx — decide who may see a page. (The server still enforces the
// real rules; these just keep people from landing on screens that won't work.)
import { Navigate, Outlet } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { hasAny } from "../auth/roles";

// Wrap pages that need a logged-in user.
export function RequireAuth() {
  const { me, loading } = useAuth();
  if (loading) return <div className="loading">Loading...</div>;
  if (!me) return <Navigate to="/login" replace />;
  return <Outlet />;
}

// Wrap pages that need one of the given roles.
export function RequireRole({ roles }) {
  const { me } = useAuth();
  if (!hasAny(me?.roles, roles)) return <Navigate to="/" replace />;
  return <Outlet />;
}
