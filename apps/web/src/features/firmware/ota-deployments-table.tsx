import { History } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useOtaDeployments } from "@/hooks/use-admin-firmware";
import type { OtaState } from "@/lib/api-types";
import { formatDateTime } from "@/lib/format";

const STATE: Record<OtaState, { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
  pending: { label: "pendiente", variant: "outline" },
  downloading: { label: "descargando", variant: "secondary" },
  success: { label: "completada", variant: "default" },
  failed: { label: "falló", variant: "destructive" },
  rejected_busy: { label: "rechazada (ocupado)", variant: "destructive" },
  // Sin noticias del equipo en 15 min (apagado/sin red). Si reporta después, se actualiza solo.
  timed_out: { label: "no responde", variant: "destructive" },
};

export function OtaDeploymentsTable({ siteId }: { siteId: string }) {
  const { data: deployments, isLoading } = useOtaDeployments(siteId);

  if (isLoading) return <Skeleton className="h-32 w-full rounded-lg" />;
  if (!deployments || deployments.length === 0) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <History className="size-4" />
        Todavía no se ha enviado ninguna actualización a este conjunto.
      </p>
    );
  }

  return (
    <div className="overflow-x-auto rounded-lg border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>OTA</TableHead>
            <TableHead>Dispositivo</TableHead>
            <TableHead>Versión</TableHead>
            <TableHead>Estado</TableHead>
            <TableHead className="w-40">Progreso</TableHead>
            <TableHead>Actualizado</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {deployments.map((d) => {
            const state = STATE[d.state] ?? { label: d.state, variant: "outline" as const };
            return (
              <TableRow key={d.id} className="hover:bg-muted/40">
                <TableCell className="font-mono text-xs text-muted-foreground">#{d.otaId}</TableCell>
                <TableCell className="font-medium">{d.target === "central" ? "Central" : `Cargador #${d.chargerId}`}</TableCell>
                <TableCell>
                  {d.releaseVersion}
                  {d.reportedVersion && d.reportedVersion !== d.releaseVersion && (
                    <span className="ml-1.5 text-xs text-muted-foreground">(reporta {d.reportedVersion})</span>
                  )}
                </TableCell>
                <TableCell>
                  <Badge variant={state.variant}>{state.label}</Badge>
                  {d.errorCode !== 0 && <span className="ml-1.5 text-xs text-destructive">código {d.errorCode}</span>}
                </TableCell>
                <TableCell>
                  <div className="flex items-center gap-2">
                    <Progress value={d.progressPct} className="h-1.5" />
                    <span className="w-9 text-right text-xs text-muted-foreground">{d.progressPct}%</span>
                  </div>
                </TableCell>
                <TableCell className="text-muted-foreground">{formatDateTime(d.updatedAt)}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
