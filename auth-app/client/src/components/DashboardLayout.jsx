// DashboardLayout.jsx — the Admin Dashboard shell. Deliberately NOT the same
// look or menu as the everyday app: different navigation, different accent.
import { NavLink, Outlet } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import Brand from "./Brand";
import ThemeToggle from "./ThemeToggle";

export default function DashboardLayout() {
  const { me, logout } = useAuth();
  return (
    <div className="app dash">
      <aside className="sidebar">
        <div>
          <Brand />
          <p className="dash-tag">Admin dashboard</p>
          <p className="who">Signed in as {me.username}</p>
        </div>

        <nav className="nav" aria-label="Admin dashboard">
          <NavLink to="/dashboard" end>
            System status
          </NavLink>
          <NavLink to="/dashboard/reports">Reports</NavLink>
          <NavLink to="/dashboard/users">Users and roles</NavLink>
          <NavLink to="/dashboard/backups">Backup and restore</NavLink>
          <NavLink to="/dashboard/audit">Audit trail</NavLink>
          <NavLink to="/dashboard/settings">Settings</NavLink>
        </nav>

        <div className="sidebar-foot">
          <NavLink to="/" className="btn btn-secondary btn-sm">
            Back to the app
          </NavLink>
          <ThemeToggle />
          <button type="button" className="btn btn-secondary btn-sm" onClick={logout}>
            Log out
          </button>
        </div>
      </aside>

      <main className="page page-wide">
        <Outlet />
      </main>
    </div>
  );
}
