import { Activity, Cpu, Gauge, Plug, WifiOff } from "lucide-react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { StatCard } from "@/components/stat-card";
import { useAdminSite } from "@/hooks/use-admin-site";
import { useAdminChargers } from "@/hooks/use-admin-chargers";
import { formatCurrentMa } from "@/lib/format";
import { ChargersTable } from "./chargers-table";
import { CreateChargerDialog } from "./create-charger-dialog";
import { MqttActivityFeed } from "./mqtt-activity-feed";
import { SiteConfigForm } from "./site-config-form";

export function AdminDashboard() {
  const { data: site, isLoading } = useAdminSite();
  const { data: chargers } = useAdminChargers();

  const enabledCount = chargers?.filter((c) => c.status === "enabled").length ?? 0;
  const loadPct = site && site.siteCapacityMa > 0 ? Math.round((site.maxSiteCurrentMa / site.siteCapacityMa) * 100) : 0;

  return (
    <div className="grid gap-4 max-w-3xl mx-auto">
      {isLoading ? (
        <Skeleton className="h-16 w-full rounded-xl" />
      ) : site && site.centralStatus !== "online" ? (
        <Alert variant="destructive" className="animate-in fade-in duration-300">
          <WifiOff />
          <AlertTitle>Central desconectada</AlertTitle>
          <AlertDescription>
            {site.centralLastSeenAt ? `Última señal: ${new Date(site.centralLastSeenAt).toLocaleString("es-CO")}.` : "Nunca se ha conectado."} Los
            cargadores no autorizarán nuevas cargas hasta que vuelva en línea.
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <StatCard icon={Plug} label="Cargadores habilitados" value={chargers ? `${enabledCount} / ${chargers.length}` : "…"} />
        <StatCard
          icon={Activity}
          label="Estado de central"
          value={site ? (site.centralStatus === "online" ? "En línea" : "Desconectada") : "…"}
        />
        <StatCard
          icon={Gauge}
          label="Corriente máx. sitio"
          value={site ? formatCurrentMa(site.maxSiteCurrentMa) : "…"}
          hint={site ? `de ${formatCurrentMa(site.siteCapacityMa)} instalados` : undefined}
          className="col-span-2 sm:col-span-1"
        />
      </div>

      {site && (
        <Card className="animate-in fade-in slide-in-from-bottom-1 duration-300">
          <CardContent className="flex flex-col gap-2">
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">Uso de capacidad instalada</span>
              <span className="font-medium">{loadPct}%</span>
            </div>
            <Progress value={loadPct} />
          </CardContent>
        </Card>
      )}

      <Card className="animate-in fade-in slide-in-from-bottom-1 duration-300 delay-75">
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-base">Cargadores</CardTitle>
          <CreateChargerDialog />
        </CardHeader>
        <CardContent>
          <ChargersTable />
        </CardContent>
      </Card>

      <SiteConfigForm />

      <Card className="animate-in fade-in slide-in-from-bottom-1 duration-300 delay-100">
        <CardContent className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
              <Cpu className="size-4.5" />
            </span>
            <div>
              <p className="text-sm font-medium">Firmware y dispositivos</p>
              <p className="text-xs text-muted-foreground">Versiones, estado en vivo y actualizaciones remotas (OTA).</p>
            </div>
          </div>
          <Button asChild size="sm" variant="outline">
            <Link to="/admin/firmware">Abrir</Link>
          </Button>
        </CardContent>
      </Card>

      <MqttActivityFeed />
    </div>
  );
}
