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

export interface ChargerRepository {
  findBySiteAndChargerId(siteId: string, chargerId: number): Promise<ChargerRecord | null>;
  findByUserId(userId: string): Promise<ChargerRecord | null>;
  findAllBySite(siteId: string): Promise<ChargerRecord[]>;
  update(siteId: string, chargerId: number, patch: ChargerPatch): Promise<ChargerRecord | null>;
}
