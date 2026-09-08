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
  userId?: string | null;
}

export interface CreateChargerInput {
  siteId: string;
  chargerId: number;
  maxCurrentMa: number;
  userId?: string | null;
}

export type CreateChargerResult = { ok: true; charger: ChargerRecord } | { ok: false; reason: "already_exists" };

export interface ChargerRepository {
  findBySiteAndChargerId(siteId: string, chargerId: number): Promise<ChargerRecord | null>;
  findByUserId(userId: string): Promise<ChargerRecord | null>;
  findAllBySite(siteId: string): Promise<ChargerRecord[]>;
  update(siteId: string, chargerId: number, patch: ChargerPatch): Promise<ChargerRecord | null>;
  create(input: CreateChargerInput): Promise<CreateChargerResult>;
}
