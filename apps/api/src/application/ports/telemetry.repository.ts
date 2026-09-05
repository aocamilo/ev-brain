export interface TelemetryReading {
  chargerId: number;
  currentMa: number;
  energyWhDelta: number;
}

export interface LatestTelemetry {
  currentMa: number;
  recordedAt: Date;
}

export interface TelemetryRepository {
  recordBatch(siteId: string, recordedAt: Date, readings: TelemetryReading[]): Promise<void>;
  // null si no hay ninguna muestra desde `sinceMs` atrás -- una lectura
  // vieja no cuenta como "en vivo".
  findLatestForCharger(siteId: string, chargerId: number, sinceMs: number): Promise<LatestTelemetry | null>;
  // No es autoritativo para facturar (ver record-telemetry-batch.use-case.ts)
  // -- solo para mostrar un estimado de energía/costo de la sesión en curso.
  sumEnergySince(siteId: string, chargerId: number, since: Date): Promise<number>;
}
