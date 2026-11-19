export interface SiteRecord {
  id: string;
  mqttSiteId: string;
  maxSiteCurrentMa: number;
  siteCapacityMa: number;
  safetyFactor: number;
  staticFallbackCurrentMa: number;
  pricePerKwhCents: number;
  centralStatus: string;
  // Opcionales para no obligar a cada fixture a declararlos -- Prisma
  // siempre los devuelve.
  centralLastSeenAt?: Date | null;
  centralFwVersion?: string | null;
}

export interface SiteConfigPatch {
  maxSiteCurrentMa: number;
  safetyFactor: number;
  staticFallbackCurrentMa: number;
  pricePerKwhCents: number;
}

export interface SiteRepository {
  findById(siteId: string): Promise<SiteRecord | null>;
  findByMqttSiteId(mqttSiteId: string): Promise<SiteRecord | null>;
  findAll(): Promise<SiteRecord[]>;
  updateCentralStatus(siteId: string, status: string, lastSeenAt: Date): Promise<void>;
  updateConfig(siteId: string, patch: SiteConfigPatch): Promise<SiteRecord | null>;
  updateCentralFwVersion(siteId: string, fwVersion: string): Promise<void>;
}
