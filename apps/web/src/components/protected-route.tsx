import { Navigate, Outlet } from "react-router";
import { useSession } from "@/lib/auth-client";

export function ProtectedRoute() {
  const { data, isPending } = useSession();

  if (isPending) return null;
  if (!data?.user) return <Navigate to="/login" replace />;

  return <Outlet />;
}
