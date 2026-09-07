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
}

export interface ChargerPatch {
  status?: string;
  maxCurrentMa?: number;
}

export interface CheckoutParams {
  publicKey: string;
  amountCents: number;
  currency: string;
  reference: string;
  signature: string;
  redirectUrl: string;
}
