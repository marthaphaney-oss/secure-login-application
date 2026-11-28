// Layout.jsx — the sidebar (a top bar on phones) + the page area.
// <Outlet /> is where the current page (Overview, Security, Admin) is drawn.
import { NavLink, Outlet } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { DASHBOARD_ROLES, hasAny, PANEL_ROLES } from "../auth/roles";
import Brand from "./Brand";
import ThemeToggle from "./ThemeToggle";

export default function Layout() {
  const { me, logout } = useAuth();

  return (
    <div className="app">
      <aside className="sidebar">
        <div>
          <Brand />
          <p className="who">Signed in as {me.username}</p>
        </div>

        <nav className="nav" aria-label="Main">
          {/* NavLink adds the "active" class by itself when its URL matches */}
          <NavLink to="/" end>
            Overview
          </NavLink>
          <NavLink to="/records">Records</NavLink>
          <NavLink to="/keys">Public keys</NavLink>
          <NavLink to="/security">Security</NavLink>
          {hasAny(me.roles, PANEL_ROLES) && <NavLink to="/admin">Admin</NavLink>}
          {hasAny(me.roles, DASHBOARD_ROLES) && (
            <NavLink to="/dashboard" className="nav-dash">
              Admin dashboard
            </NavLink>
          )}
        </nav>

        <div className="sidebar-foot">
          <ThemeToggle />
          <button type="button" className="btn btn-secondary btn-sm" onClick={logout}>
            Log out
          </button>
        </div>
      </aside>

      <main className="page">
        <Outlet />
      </main>
    </div>
  );
}
