import { ArrowLeft, Cpu, FileCode, History } from "lucide-react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useAdminSite } from "@/hooks/use-admin-site";
import { FirmwareReleasesTable } from "./firmware-releases-table";
import { OtaDeploymentsTable } from "./ota-deployments-table";
import { SiteDevicesTable } from "./site-devices-table";
import { GridCard } from "./grid-card";
import { StartOtaDialog } from "./start-ota-dialog";
import { UploadFirmwareDialog } from "./upload-firmware-dialog";

export function FirmwarePage() {
  const { data: site, isLoading } = useAdminSite();

  return (
    <div className="grid gap-4 max-w-4xl mx-auto">
      <div className="flex items-center justify-between">
        <Button asChild variant="ghost" size="sm" className="text-muted-foreground hover:text-foreground">
          <Link to="/admin">
            <ArrowLeft className="size-4" />
            Panel
          </Link>
        </Button>
        <h2 className="text-lg font-semibold">Firmware y dispositivos</h2>
      </div>

      {isLoading || !site ? (
        <Skeleton className="h-48 w-full rounded-xl" />
      ) : (
        <>
          <Card className="animate-in fade-in slide-in-from-bottom-1 duration-300">
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <div className="grid gap-1">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Cpu className="size-4.5 text-muted-foreground" />
                  Dispositivos
                </CardTitle>
                <CardDescription>Inventario reportado por la central y telemetría en vivo.</CardDescription>
              </div>
              <StartOtaDialog siteId={site.id} target="charger" label="Actualizar todos los cargadores" variant="default" />
            </CardHeader>
            <CardContent>
              <SiteDevicesTable siteId={site.id} />
            </CardContent>
          </Card>

          <GridCard siteId={site.id} />

          <Card className="animate-in fade-in slide-in-from-bottom-1 duration-300 delay-75">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <History className="size-4.5 text-muted-foreground" />
                Actualizaciones enviadas
              </CardTitle>
            </CardHeader>
            <CardContent>
              <OtaDeploymentsTable siteId={site.id} />
            </CardContent>
          </Card>
        </>
      )}

      <Card className="animate-in fade-in slide-in-from-bottom-1 duration-300 delay-150">
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="flex items-center gap-2 text-base">
            <FileCode className="size-4.5 text-muted-foreground" />
            Releases de firmware
          </CardTitle>
          <UploadFirmwareDialog />
        </CardHeader>
        <CardContent>
          <FirmwareReleasesTable />
        </CardContent>
      </Card>
    </div>
  );
}
