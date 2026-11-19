export interface ChargingSessionRecord {
  id: string;
  siteId: string;
  chargerId: number;
  userId: string;
  startedAt: Date;
  grantedCurrentMa: number;
  grantedQuotaWh: number;
  // session_id u32 que asigna la central (firmware v2), como string decimal.
  // null hasta que llega "started" o "finished" con session_id.
  centralSessionId?: string | null;
}

export interface ClosedSessionRecord {
  id: string;
  startedAt: Date;
  endedAt: Date;
  totalEnergyWh: number;
  costCents: number | null;
  endReason: string | null;
}

export interface OpenSessionInput {
  siteId: string;
  chargerRefId: string;
  chargerId: number;
  userId: string;
  grantedCurrentMa: number;
  grantedQuotaWh: number;
}

export type CreateOpenSessionResult =
  | { ok: true; session: ChargingSessionRecord }
  // ya hay una sesión abierta para este cargador (openKey único) — no se
  // vuelve a autorizar ni se renueva cuota por accidente.
  | { ok: false; reason: "already_open" };

export interface SettleInput {
  siteId: string;
  chargerId: number;
  endedAt: Date;
  totalEnergyWh: number;
  costCents: number;
  endReason: string;
  centralSessionId?: string;
}

export type SettleResult =
  | { ok: true; sessionId: string }
  // Ninguna sesión abierta con esa clave: o es un evento huérfano, o es un
  // duplicado QoS 1 de un evento que ya se liquidó antes. Ambos casos se
  // tratan igual: no hay nada que hacer, no es un error.
  | { ok: false; reason: "no_open_session" };

/**
 * `createOpen` y `settleAndClose` encapsulan cada uno una operación
 * atómica de varias tablas (sesión + usuario + WalletTransaction). La capa
 * de aplicación pide "abrí esta sesión" / "liquidá esta sesión" como una
 * sola operación de dominio — el adaptador Prisma es quien sabe que eso
 * significa una transacción; el puerto no expone ese detalle.
 */
export interface ChargingSessionRepository {
  createOpen(input: OpenSessionInput): Promise<CreateOpenSessionResult>;
  // Necesario para saber a qué usuario liquidar ANTES de calcular el costo
  // (el dominio necesita el saldo actual para clampear, ver
  // domain/charging-session/charging-session.ts::settle).
  findOpenByKey(siteId: string, chargerId: number): Promise<ChargingSessionRecord | null>;
  settleAndClose(input: SettleInput): Promise<SettleResult>;
  /** Liga el session_id de la central a la sesión abierta, solo si aún no tiene uno. */
  bindCentralSessionId(siteId: string, chargerId: number, centralSessionId: string): Promise<void>;
  /** ¿Ya se liquidó una sesión de este cargador con ese session_id de la central? */
  existsClosedWithCentralSessionId(siteId: string, chargerId: number, centralSessionId: string): Promise<boolean>;
  findOpenByUser(userId: string): Promise<ChargingSessionRecord | null>;
  listByUser(userId: string, limit: number, offset: number): Promise<{ items: ClosedSessionRecord[]; total: number }>;
  /** chargerId (el u16 de ESP-NOW) -> suma de totalEnergyWh de sus sesiones cerradas en el sitio. */
  sumEnergyByChargerForSite(siteId: string): Promise<Record<number, number>>;
}
