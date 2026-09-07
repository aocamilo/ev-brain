import { useState } from "react";
import { toast } from "sonner";
import { Coins, Loader2, Plug, Square, Zap, ZapOff } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LiveCurrentGauge } from "@/components/live-current-gauge";
import { useStartCharge, useStopCharge } from "@/hooks/use-charge-actions";
import type { ResidentSummary } from "@/lib/api-types";
import { describeRejection, formatEnergyWh, formatCents, formatDateTime } from "@/lib/format";

export function ChargeCard({ summary }: { summary: ResidentSummary }) {
  const { charger, activeSession, live } = summary;
  const startCharge = useStartCharge();
  const stopCharge = useStopCharge();
  const [authorizing, setAuthorizing] = useState(false);

  if (!charger) {
    return (
      <Card className="animate-in fade-in slide-in-from-bottom-1 duration-300 delay-75">
        <CardHeader>
          <CardTitle>Cargador</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="flex items-center gap-2 text-muted-foreground">
            <ZapOff className="size-4 shrink-0" />
            No tienes un cargador asignado todavía. Contacta al administrador del conjunto.
          </p>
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
    <Card className="animate-in fade-in slide-in-from-bottom-1 duration-300 delay-75">
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="flex items-center gap-2">
          <Plug className="size-4.5 text-muted-foreground" />
          Cargador #{charger.chargerId}
        </CardTitle>
        <Badge variant={charger.status === "enabled" ? "default" : "secondary"}>{charger.status === "enabled" ? "habilitado" : "deshabilitado"}</Badge>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {activeSession ? (
          <>
            <div className="flex items-center gap-2">
              <span className="relative flex size-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75" />
                <span className="relative inline-flex size-2 rounded-full bg-primary" />
              </span>
              <span className="text-sm font-medium">Cargando desde {formatDateTime(activeSession.startedAt)}</span>
            </div>

            <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center">
              <LiveCurrentGauge currentMa={live?.currentMa ?? 0} maxCurrentMa={activeSession.grantedCurrentMa} />
              <div className="grid flex-1 grid-cols-2 gap-2">
                <div className="rounded-lg border bg-muted/40 p-3">
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Zap className="size-3.5" />
                    Energía
                  </p>
                  <p className="mt-0.5 text-lg font-semibold">{formatEnergyWh(activeSession.energyWhEstimated)}</p>
                </div>
                <div className="rounded-lg border bg-muted/40 p-3">
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Coins className="size-3.5" />
                    Costo estimado
                  </p>
                  <p className="mt-0.5 text-lg font-semibold">{formatCents(activeSession.costCentsEstimated)}</p>
                </div>
              </div>
            </div>
            {!live && <p className="text-xs text-muted-foreground">Sin datos de corriente recientes.</p>}

            <Button variant="destructive" onClick={handleStop} disabled={stopCharge.isPending}>
              {stopCharge.isPending ? <Loader2 className="size-4 animate-spin" /> : <Square className="size-4" />}
              Detener carga
            </Button>
          </>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">No hay una carga en curso.</p>
            <Button onClick={handleStart} disabled={authorizing || charger.status !== "enabled"}>
              {authorizing ? <Loader2 className="size-4 animate-spin" /> : <Zap className="size-4" fill="currentColor" />}
              {authorizing ? "Autorizando…" : "Iniciar carga"}
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}
