import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useAdminSite } from "@/hooks/use-admin-site";
import { ChargersTable } from "./chargers-table";
import { SiteConfigForm } from "./site-config-form";

export function AdminDashboard() {
  const { data: site, isLoading } = useAdminSite();

  return (
    <div className="grid gap-4 max-w-3xl mx-auto">
      {isLoading ? (
        <Skeleton className="h-16 w-full" />
      ) : site && site.centralStatus !== "online" ? (
        <Alert variant="destructive">
          <AlertTitle>Central desconectada</AlertTitle>
          <AlertDescription>
            {site.centralLastSeenAt ? `Última señal: ${new Date(site.centralLastSeenAt).toLocaleString("es-CO")}.` : "Nunca se ha conectado."} Los
            cargadores no autorizarán nuevas cargas hasta que vuelva en línea.
          </AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Cargadores</CardTitle>
        </CardHeader>
        <CardContent>
          <ChargersTable />
        </CardContent>
      </Card>

      <SiteConfigForm />
    </div>
  );
}
