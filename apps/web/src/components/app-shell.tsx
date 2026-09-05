import { Outlet, useNavigate } from "react-router";
import { Button } from "@/components/ui/button";
import { useSession, signOut } from "@/lib/auth-client";

export function AppShell({ title }: { title: string }) {
  const { data } = useSession();
  const navigate = useNavigate();

  async function handleLogout() {
    await signOut();
    navigate("/login", { replace: true });
  }

  return (
    <div className="min-h-svh flex flex-col">
      <header className="border-b flex items-center justify-between px-4 py-3">
        <div>
          <h1 className="font-semibold text-lg">{title}</h1>
          {data?.user && <p className="text-sm text-muted-foreground">{data.user.email}</p>}
        </div>
        <Button variant="outline" size="sm" onClick={handleLogout}>
          Cerrar sesión
        </Button>
      </header>
      <main className="flex-1 p-4">
        <Outlet />
      </main>
    </div>
  );
}
