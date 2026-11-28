// App.jsx — just the map of URLs -> pages.
import { Navigate, Route, Routes } from "react-router-dom";
import Layout from "./components/Layout";
import DashboardLayout from "./components/DashboardLayout";
import { RequireAuth, RequireRole } from "./components/RouteGuards";
import { DASHBOARD_ROLES, PANEL_ROLES } from "./auth/roles";
import Login from "./pages/Login";
import TwoFactor from "./pages/TwoFactor";
import Overview from "./pages/Overview";
import Security from "./pages/Security";
import Admin from "./pages/Admin";
import Records from "./pages/Records";
import PublicKeys from "./pages/PublicKeys";
import Status from "./pages/dashboard/Status";
import Reports from "./pages/dashboard/Reports";
import Users from "./pages/dashboard/Users";
import Backups from "./pages/dashboard/Backups";
import Audit from "./pages/dashboard/Audit";
import Settings from "./pages/dashboard/Settings";

export default function App() {
  return (
    <Routes>
      {/* Public pages */}
      <Route path="/login" element={<Login />} />
      <Route path="/login/2fa" element={<TwoFactor />} />

      {/* Pages that need a logged-in user */}
      <Route element={<RequireAuth />}>
        {/* The everyday app, in the sidebar layout */}
        <Route element={<Layout />}>
          <Route index element={<Overview />} />
          <Route path="records" element={<Records />} />
          <Route path="keys" element={<PublicKeys />} />
          <Route path="security" element={<Security />} />
          <Route element={<RequireRole roles={PANEL_ROLES} />}>
            <Route path="admin" element={<Admin />} />
          </Route>
        </Route>

        {/* The Admin Dashboard: a different layout, and administrator only */}
        <Route element={<RequireRole roles={DASHBOARD_ROLES} />}>
          <Route path="dashboard" element={<DashboardLayout />}>
            <Route index element={<Status />} />
            <Route path="reports" element={<Reports />} />
            <Route path="users" element={<Users />} />
            <Route path="backups" element={<Backups />} />
            <Route path="audit" element={<Audit />} />
            <Route path="settings" element={<Settings />} />
          </Route>
        </Route>
      </Route>

      {/* Anything else goes home (which redirects to /login if needed) */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
