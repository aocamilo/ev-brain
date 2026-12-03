import { BatteryCharging, LayoutDashboard, LogOut, Zap } from "lucide-react";
import { NavLink, Outlet, useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import { useSession, signOut } from "@/lib/auth-client";

export function AppShell({ title }: { title: string }) {
  const { data } = useSession();
  const navigate = useNavigate();
  const isAdmin = (data?.user as { role?: string } | undefined)?.role === "site_admin";

  async function handleLogout() {
    await signOut();
    navigate("/login", { replace: true });
  }

  return (
    <div className="min-h-svh flex flex-col bg-gradient-to-b from-secondary/40 to-background">
      <header className="sticky top-0 z-10 border-b bg-background/80 backdrop-blur-md">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
              <Zap className="size-5" fill="currentColor" />
            </span>
            <div>
              <h1 className="font-semibold leading-tight">{title}</h1>
              {data?.user && <p className="text-xs text-muted-foreground leading-tight">{data.user.email}</p>}
            </div>
          </div>
          <div className="flex items-center gap-1">
            {isAdmin && (
              <nav className="flex items-center gap-1">
                <Button variant="ghost" size="sm" asChild>
                  <NavLink to="/admin" end className={({ isActive }) => (isActive ? "text-foreground" : "text-muted-foreground")}>
                    <LayoutDashboard className="size-4" />
                    <span className="hidden sm:inline">Admin</span>
                  </NavLink>
                </Button>
                {/* Un admin también puede tener cargador (y saldo) a su nombre. */}
                <Button variant="ghost" size="sm" asChild>
                  <NavLink to="/app" className={({ isActive }) => (isActive ? "text-foreground" : "text-muted-foreground")}>
                    <BatteryCharging className="size-4" />
                    <span className="hidden sm:inline">Mi cargador</span>
                  </NavLink>
                </Button>
              </nav>
            )}
            <Button variant="ghost" size="sm" onClick={handleLogout} className="text-muted-foreground hover:text-foreground">
              <LogOut className="size-4" />
              <span className="hidden sm:inline">Cerrar sesión</span>
            </Button>
          </div>
        </div>
      </header>
      <main className="flex-1 px-4 py-6">
        <Outlet />
      </main>
    </div>
  );
}
