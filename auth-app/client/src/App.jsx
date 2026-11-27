// App.jsx — just the map of URLs -> pages.
import { Navigate, Route, Routes } from "react-router-dom";
import Layout from "./components/Layout";
import { RequireAuth, RequireRole } from "./components/RouteGuards";
import { PANEL_ROLES } from "./auth/roles";
import Login from "./pages/Login";
import TwoFactor from "./pages/TwoFactor";
import Overview from "./pages/Overview";
import Security from "./pages/Security";
import Admin from "./pages/Admin";

export default function App() {
  return (
    <Routes>
      {/* Public pages */}
      <Route path="/login" element={<Login />} />
      <Route path="/login/2fa" element={<TwoFactor />} />

      {/* Pages that need a logged-in user, all drawn inside the sidebar layout */}
      <Route element={<RequireAuth />}>
        <Route element={<Layout />}>
          <Route index element={<Overview />} />
          <Route path="security" element={<Security />} />

          {/* ...and the admin page also needs one of these roles */}
          <Route element={<RequireRole roles={PANEL_ROLES} />}>
            <Route path="admin" element={<Admin />} />
          </Route>
        </Route>
      </Route>

      {/* Anything else goes home (which redirects to /login if needed) */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
