import { Injectable } from "@nestjs/common";

/** Una línea de la acometida medida por un PZEM del maestro. */
export interface GridLineReading {
  n: number;
  ok: boolean;
  v: number | null;
  i: number | null;
  w: number | null;
  pf: number | null;
  hz: number | null;
}

/** Lo que reporta central/grid (ver docs/20-protocolo-mqtt.md). */
export interface GridReading {
  /** sin_medidor | monofasico_2l | trifasico */
  mode: string | null;
  /** Todas las líneas configuradas tienen lectura reciente. */
  fresh: boolean;
  totalW: number | null;
  totalVa: number | null;
  lines: GridLineReading[];
  /** Corriente que consumen hoy los cargadores (mA). */
  evMa: number | null;
  /** Presupuesto EV que está aplicando el maestro (mA). */
  budgetMa: number | null;
  /** servidor | medidor_acometida | fallback_medidor_caido | ... */
  budgetSource: string | null;
  /** El medidor está recortando por debajo del tope administrativo. */
  limited: boolean;
  /** Capacidad por línea que tiene el maestro (mA), 0 = no informada. */
  capacityMa: number | null;
  receivedAt: string;
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function str(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

/**
 * Última lectura de la acometida por sitio, SOLO en memoria (como
 * ChargerTelemetryDetailService): es diagnóstico en vivo para el panel de
 * admin, no historia. Se pierde al reiniciar la API, a propósito.
 */
@Injectable()
export class GridTelemetryService {
  private readonly bySite = new Map<string, GridReading>();

  record(mqttSiteId: string, data: Record<string, unknown>, receivedAt: Date = new Date()): void {
    const rawLines = Array.isArray(data.l) ? data.l : [];
    const lines: GridLineReading[] = rawLines
      .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
      .map((x, idx) => ({
        n: num(x.n) ?? idx + 1,
        ok: x.ok === true,
        v: num(x.v),
        i: num(x.i),
        w: num(x.w),
        pf: num(x.pf),
        hz: num(x.hz),
      }));

    this.bySite.set(mqttSiteId, {
      mode: str(data.mode),
      fresh: data.fresh === true,
      totalW: num(data.total_w),
      totalVa: num(data.total_va),
      lines,
      evMa: num(data.ev_ma),
      budgetMa: num(data.budget_ma),
      budgetSource: str(data.budget_source),
      limited: data.limited === true,
      capacityMa: num(data.capacity_ma),
      receivedAt: receivedAt.toISOString(),
    });
  }

  getLatest(mqttSiteId: string): GridReading | null {
    return this.bySite.get(mqttSiteId) ?? null;
  }
}
