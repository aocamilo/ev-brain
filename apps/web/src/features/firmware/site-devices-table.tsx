import { Cpu } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useSiteDevices } from "@/hooks/use-admin-firmware";
import type { ChargerTelemetryDetail } from "@/lib/api-types";
import { StartOtaDialog } from "./start-ota-dialog";

const STATE_LABELS: Record<string, string> = {
  standby: "en espera",
  connected: "conectado",
  charging: "cargando",
  fault: "falla",
};

function fmt(value: number | null | undefined, unit: string, digits = 1): string {
  if (value === null || value === undefined) return "—";
  return `${value.toLocaleString("es-CO", { maximumFractionDigits: digits })} ${unit}`;
}

function LiveReadings({ telemetry }: { telemetry: ChargerTelemetryDetail | null }) {
  if (!telemetry) return <span className="text-muted-foreground">sin datos</span>;
  return (
    <span className="font-mono text-xs" title={`Recibido ${new Date(telemetry.receivedAt).toLocaleTimeString("es-CO")}`}>
      {fmt(telemetry.gridV, "V", 0)} · {fmt(telemetry.currentA, "A")} · {fmt(telemetry.powerW === null ? null : telemetry.powerW / 1000, "kW", 2)} · PF{" "}
      {fmt(telemetry.pf, "", 2)}
    </span>
  );
}

function OnlineBadge({ online }: { online: boolean }) {
  return (
    <Badge variant={online ? "default" : "secondary"} className="gap-1.5">
      <span className={`size-1.5 rounded-full ${online ? "bg-primary-foreground" : "bg-muted-foreground"}`} />
      {online ? "en línea" : "desconectado"}
    </Badge>
  );
}

export function SiteDevicesTable({ siteId }: { siteId: string }) {
  const { data, isLoading } = useSiteDevices(siteId);

  if (isLoading) return <Skeleton className="h-40 w-full rounded-lg" />;
  if (!data) return <p className="text-sm text-muted-foreground">No se pudo cargar el inventario.</p>;

  return (
    <div className="overflow-x-auto rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Dispositivo</TableHead>
            <TableHead>Versión</TableHead>
            <TableHead>Conexión</TableHead>
            <TableHead>Estado</TableHead>
            <TableHead>En vivo (V · A · kW · PF)</TableHead>
            <TableHead className="text-right">Acciones</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow className="hover:bg-muted/40">
            <TableCell className="font-medium">
              <span className="flex items-center gap-1.5">
                <Cpu className="size-3.5" />
                Central
              </span>
            </TableCell>
            <TableCell>{data.central.fwVersion ?? "—"}</TableCell>
            <TableCell>
              <OnlineBadge online={data.central.status === "online"} />
            </TableCell>
            <TableCell className="text-muted-foreground">—</TableCell>
            <TableCell className="text-muted-foreground">—</TableCell>
            <TableCell className="flex justify-end">
              <StartOtaDialog siteId={siteId} target="central" currentVersion={data.central.fwVersion} />
            </TableCell>
          </TableRow>
          {data.chargers.map((charger) => {
            const state = charger.telemetry?.state ?? charger.lastState;
            return (
              <TableRow key={charger.id} className="hover:bg-muted/40">
                <TableCell className="font-medium">
                  #{charger.chargerId}
                  {charger.mode && <span className="ml-1.5 text-xs text-muted-foreground">({charger.mode === "slave" ? "esclavo" : "autónomo"})</span>}
                </TableCell>
                <TableCell>{charger.fwVersion ?? "—"}</TableCell>
                <TableCell>
                  <OnlineBadge online={charger.online} />
                </TableCell>
                <TableCell className={state === "fault" ? "text-destructive" : "text-muted-foreground"}>{state ? (STATE_LABELS[state] ?? state) : "—"}</TableCell>
                <TableCell>
                  <LiveReadings telemetry={charger.telemetry} />
                </TableCell>
                <TableCell className="flex justify-end">
                  <StartOtaDialog siteId={siteId} target="charger" chargerId={charger.chargerId} currentVersion={charger.fwVersion} />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
