export interface ResidentSummary {
  user: { id: string; email: string; name: string; role: string; balanceCents: number };
  site: { pricePerKwhCents: number; centralStatus: string };
  charger: { chargerId: number; status: string; maxCurrentMa: number } | null;
  activeSession: {
    id: string;
    startedAt: string;
    grantedCurrentMa: number;
    grantedQuotaWh: number;
    energyWhEstimated: number;
    costCentsEstimated: number;
  } | null;
  live: { currentMa: number; recordedAt: string } | null;
}

export interface ClosedSessionRecord {
  id: string;
  startedAt: string;
  endedAt: string;
  totalEnergyWh: number;
  costCents: number;
  endReason: string;
}

export interface ResidentSessionsPage {
  items: ClosedSessionRecord[];
  total: number;
}

export interface SiteRecord {
  id: string;
  mqttSiteId: string;
  name: string;
  maxSiteCurrentMa: number;
  siteCapacityMa: number;
  safetyFactor: number;
  staticFallbackCurrentMa: number;
  pricePerKwhCents: number;
  centralStatus: string;
  centralLastSeenAt: string | null;
}

export interface SiteConfigPatch {
  maxSiteCurrentMa: number;
  safetyFactor: number;
  staticFallbackCurrentMa: number;
  pricePerKwhCents: number;
}

export interface ChargerRecord {
  id: string;
  siteId: string;
  chargerId: number;
  userId: string | null;
  maxCurrentMa: number;
  status: string;
  totalEnergyWh: number;
}

export interface ChargerPatch {
  status?: string;
  maxCurrentMa?: number;
  userId?: string;
}

export interface CreateChargerInput {
  chargerId: number;
  maxCurrentMa: number;
  userId?: string;
}

export interface ResidentOption {
  id: string;
  email: string;
  name: string;
  role?: string;
}

export interface MqttLogEntry {
  topic: string;
  payload: string;
  receivedAt: string;
}

export type TopUpStatus = "pending" | "confirmed" | "failed";

export interface CheckoutParams {
  publicKey: string;
  amountCents: number;
  currency: string;
  reference: string;
  signature: string;
  redirectUrl?: string;
}

// --- Firmware / OTA (docs/70-operacion-y-despliegue.md) ---

export type FirmwareTarget = "central" | "charger";

export interface FirmwareRelease {
  id: string;
  target: FirmwareTarget;
  version: string;
  sha256: string;
  sizeBytes: number;
  notes: string | null;
  /** esp32 (placas de prueba), esp32s3 (equipos reales), ... */
  chip: string;
  createdAt: string;
}

export type OtaState = "pending" | "downloading" | "success" | "failed" | "rejected_busy" | "timed_out";

export interface OtaDeployment {
  id: number;
  otaId: number;
  siteId: string;
  releaseId: string;
  releaseVersion: string;
  target: FirmwareTarget;
  chargerId: number | null;
  state: OtaState;
  progressPct: number;
  errorCode: number;
  reportedVersion: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface StartOtaInput {
  releaseId: string;
  /** Ausente o 0 = todos los cargadores del sitio. */
  chargerId?: number;
}

export interface ChargerTelemetryDetail {
  chargerId: number;
  state: string | null;
  pilotV: number | null;
  gridV: number | null;
  currentA: number | null;
  powerW: number | null;
  pf: number | null;
  appliedCurrentA: number | null;
  energyTotalWh: number | null;
  sessionEnergyWh: number | null;
  sessionSeconds: number | null;
  mode: string | null;
  fwVersion: string | null;
  receivedAt: string;
}

export interface ChargerDevice {
  id: string;
  chargerId: number;
  status: string;
  fwVersion: string | null;
  online: boolean;
  lastState: string | null;
  mode: string | null;
  lastSeenAt: string | null;
  telemetry: ChargerTelemetryDetail | null;
}

export interface GridLineReading {
  n: number;
  ok: boolean;
  v: number | null;
  i: number | null;
  w: number | null;
  pf: number | null;
  hz: number | null;
}

/** Acometida medida por el maestro (central/grid). */
export interface GridReading {
  mode: string | null;
  fresh: boolean;
  totalW: number | null;
  totalVa: number | null;
  lines: GridLineReading[];
  evMa: number | null;
  budgetMa: number | null;
  budgetSource: string | null;
  limited: boolean;
  capacityMa: number | null;
  receivedAt: string;
}

export interface SiteDevices {
  central: { status: string; fwVersion: string | null; lastSeenAt: string | null };
  chargers: ChargerDevice[];
  grid: GridReading | null;
}
