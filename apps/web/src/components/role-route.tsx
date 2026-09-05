import { Navigate, Outlet } from "react-router";
import { useSession } from "@/lib/auth-client";
import { homePathFor, type Role } from "@/lib/roles";

export function RoleRoute({ role }: { role: Role }) {
  const { data, isPending } = useSession();

  if (isPending) return null;
  const user = data?.user as { role?: string } | undefined;
  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== role) return <Navigate to={homePathFor(user.role)} replace />;

  return <Outlet />;
}
