import { Navigate, Route, Routes } from "react-router";
import { AppShell } from "@/components/app-shell";
import { ProtectedRoute } from "@/components/protected-route";
import { RoleRoute } from "@/components/role-route";
import { LoginPage } from "@/features/auth/login-page";
import { ResidentDashboard } from "@/features/resident/resident-dashboard";
import { AdminDashboard } from "@/features/admin/admin-dashboard";
import { FirmwarePage } from "@/features/firmware/firmware-page";
import { NotFoundPage } from "@/features/not-found-page";
import { useSession } from "@/lib/auth-client";
import { homePathFor } from "@/lib/roles";

function HomeRedirect() {
  const { data, isPending } = useSession();
  if (isPending) return null;
  return <Navigate to={homePathFor((data?.user as { role?: string } | undefined)?.role)} replace />;
}

function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />

      <Route element={<ProtectedRoute />}>
        <Route path="/" element={<HomeRedirect />} />

        <Route element={<AppShell title="EV-Brain" />}>
          <Route path="/app" element={<ResidentDashboard />} />

          <Route element={<RoleRoute role="site_admin" />}>
            <Route path="/admin" element={<AdminDashboard />} />
            <Route path="/admin/firmware" element={<FirmwarePage />} />
          </Route>
        </Route>
      </Route>

      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}

export default App;
