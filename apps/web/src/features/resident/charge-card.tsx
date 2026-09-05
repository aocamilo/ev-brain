import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useStartCharge, useStopCharge } from "@/hooks/use-charge-actions";
import type { ResidentSummary } from "@/lib/api-types";
import { describeRejection, formatCurrentMa, formatEnergyWh, formatCents, formatDateTime } from "@/lib/format";

export function ChargeCard({ summary }: { summary: ResidentSummary }) {
  const { charger, activeSession, live } = summary;
  const startCharge = useStartCharge();
  const stopCharge = useStopCharge();
  const [authorizing, setAuthorizing] = useState(false);

  if (!charger) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Cargador</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-muted-foreground">No tienes un cargador asignado todavía. Contacta al administrador del conjunto.</p>
        </CardContent>
      </Card>
    );
  }

  async function handleStart() {
    setAuthorizing(true);
    try {
      const result = await startCharge.mutateAsync();
      if (!result.authorized) {
        toast.error(describeRejection(result.reason));
      }
      // Si fue autorizada, la sesión activa aparece cuando /me/summary
      // refresque (la central es quien la abre de verdad) -- no asumimos
      // "cargando" solo porque la decisión inicial fue positiva.
    } finally {
      setAuthorizing(false);
    }
  }

  async function handleStop() {
    await stopCharge.mutateAsync();
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle>Cargador #{charger.chargerId}</CardTitle>
        <Badge variant={charger.status === "enabled" ? "default" : "secondary"}>{charger.status === "enabled" ? "habilitado" : "deshabilitado"}</Badge>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {activeSession ? (
          <>
            <div className="flex items-center gap-2">
              <span className="relative flex size-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-500 opacity-75" />
                <span className="relative inline-flex size-2 rounded-full bg-green-600" />
              </span>
              <span className="text-sm font-medium">Cargando desde {formatDateTime(activeSession.startedAt)}</span>
            </div>
            <dl className="grid grid-cols-2 gap-2 text-sm">
              <dt className="text-muted-foreground">Corriente en vivo</dt>
              <dd>{live ? formatCurrentMa(live.currentMa) : "sin datos recientes"}</dd>
              <dt className="text-muted-foreground">Corriente otorgada</dt>
              <dd>{formatCurrentMa(activeSession.grantedCurrentMa)}</dd>
              <dt className="text-muted-foreground">Energía estimada</dt>
              <dd>{formatEnergyWh(activeSession.energyWhEstimated)}</dd>
              <dt className="text-muted-foreground">Costo estimado</dt>
              <dd>{formatCents(activeSession.costCentsEstimated)}</dd>
            </dl>
            <Button variant="destructive" onClick={handleStop} disabled={stopCharge.isPending}>
              {stopCharge.isPending ? "Deteniendo…" : "Detener carga"}
            </Button>
          </>
        ) : (
          <>
            <p className="text-muted-foreground text-sm">No hay una carga en curso.</p>
            <Button onClick={handleStart} disabled={authorizing || charger.status !== "enabled"}>
              {authorizing ? "Autorizando…" : "Iniciar carga"}
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}
