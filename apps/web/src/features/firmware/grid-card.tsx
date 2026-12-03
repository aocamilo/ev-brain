import { Zap } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { useSiteDevices } from "@/hooks/use-admin-firmware";
import type { GridReading } from "@/lib/api-types";

const MODE_LABELS: Record<string, string> = {
  monofasico_2l: "Monofásico L1 + L2",
  trifasico: "Trifásico L1 + L2 + L3",
  sin_medidor: "Sin medidor",
};

const BUDGET_SOURCE: Record<string, string> = {
  medidor_acometida: "según la medición de la acometida",
  servidor: "fijo, configurado en el servidor",
  servidor_sin_capacidad: "fijo: falta la capacidad de la acometida",
  fallback_medidor_caido: "de respaldo: el medidor no está leyendo",
  fallback_sin_config: "de respaldo: el maestro no tiene la config",
};

function amps(ma: number | null): string {
  return ma === null ? "—" : `${(ma / 1000).toLocaleString("es-CO", { maximumFractionDigits: 1 })} A`;
}

function GridBody({ grid }: { grid: GridReading }) {
  const capacityA = grid.capacityMa ? grid.capacityMa / 1000 : null;
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge variant="outline">{MODE_LABELS[grid.mode ?? ""] ?? grid.mode ?? "—"}</Badge>
        {grid.fresh ? <Badge>leyendo</Badge> : <Badge variant="destructive">sin lectura</Badge>}
        {grid.limited && <Badge variant="destructive">recortando la carga EV</Badge>}
        <span className="text-muted-foreground">
          Total {((grid.totalW ?? 0) / 1000).toLocaleString("es-CO", { maximumFractionDigits: 2 })} kW ·{" "}
          {((grid.totalVa ?? 0) / 1000).toLocaleString("es-CO", { maximumFractionDigits: 2 })} kVA
        </span>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        {grid.lines.map((line) => {
          const pct = capacityA && line.i !== null ? Math.min(100, (line.i / capacityA) * 100) : 0;
          return (
            <div key={line.n} className="rounded-lg border p-3">
              <div className="flex items-center justify-between text-sm font-medium">
                <span>Línea L{line.n}</span>
                {!line.ok && <span className="text-xs text-destructive">sin respuesta</span>}
              </div>
              <div className="mt-1 font-mono text-xs text-muted-foreground">
                {line.v?.toFixed(0) ?? "—"} V · {line.i?.toFixed(1) ?? "—"} A · PF {line.pf?.toFixed(2) ?? "—"} · {line.hz?.toFixed(1) ?? "—"} Hz
              </div>
              {capacityA && (
                <div className="mt-2 grid gap-1">
                  <Progress value={pct} />
                  <span className="text-xs text-muted-foreground">
                    {pct.toFixed(0)} % de {capacityA.toLocaleString("es-CO")} A
                  </span>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <p className="text-sm text-muted-foreground">
        Cargadores consumiendo <b className="text-foreground">{amps(grid.evMa)}</b> de un presupuesto de{" "}
        <b className="text-foreground">{amps(grid.budgetMa)}</b>, {BUDGET_SOURCE[grid.budgetSource ?? ""] ?? grid.budgetSource}.
        {!capacityA && " Configura la capacidad por línea de la acometida para que el reparto la tenga en cuenta."}
      </p>
    </div>
  );
}

/** Acometida medida por el maestro con sus PZEM (DLM). Solo aparece si el maestro la reporta. */
export function GridCard({ siteId }: { siteId: string }) {
  const { data } = useSiteDevices(siteId);
  if (!data?.grid) return null;
  return (
    <Card className="animate-in fade-in slide-in-from-bottom-1 duration-300">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Zap className="size-4.5 text-muted-foreground" />
          Red eléctrica (acometida)
        </CardTitle>
        <CardDescription>
          Medida por el maestro. Recibido {new Date(data.grid.receivedAt).toLocaleTimeString("es-CO")}.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <GridBody grid={data.grid} />
      </CardContent>
    </Card>
  );
}
