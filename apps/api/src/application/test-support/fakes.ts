/**
 * Dobles de prueba en memoria para los puertos de application/, usados por
 * los *.spec.ts de use-cases/. Análogo a firmware/central/tests/app/fakes.py:
 * no son mocks de una librería, registran comportamiento real para poder
 * aserir sobre lo que el caso de uso hizo.
 */
import { ClockPort } from "../ports/clock.port";
import {
  AuthResponsePayload,
  CentralGatewayPort,
  OtaCommandPayload,
  SiteConfigPayload,
  StopCommandPayload,
} from "../ports/central-gateway.port";
import { SiteConfigPatch, SiteRecord, SiteRepository } from "../ports/site.repository";
import { UserRecord, UserRepository } from "../ports/user.repository";
import { ChargerPatch, ChargerRecord, ChargerRepository, CreateChargerInput, CreateChargerResult } from "../ports/charger.repository";
import { ChargerDeviceRecord, ChargerInventoryPatch } from "../ports/charger.repository";
import {
  CreateFirmwareReleaseInput,
  CreateFirmwareReleaseResult,
  FirmwareReleaseRecord,
  FirmwareReleaseRepository,
} from "../ports/firmware-release.repository";
import {
  CreateOtaDeploymentsInput,
  OtaDeploymentRecord,
  OtaDeploymentRepository,
  OtaDeploymentWithRelease,
  OtaStatePatch,
} from "../ports/ota-deployment.repository";
import { FirmwareStoragePort } from "../ports/firmware-storage.port";
import { FirmwareUrlSignerPort } from "../ports/firmware-url-signer.port";
import { FirmwareTarget } from "../../domain/firmware/firmware-release";
import { Readable } from "stream";
import {
  ChargingSessionRecord,
  ChargingSessionRepository,
  ClosedSessionRecord,
  CreateOpenSessionResult,
  OpenSessionInput,
  SettleInput,
  SettleResult,
} from "../ports/charging-session.repository";
import { LatestTelemetry, TelemetryReading, TelemetryRepository } from "../ports/telemetry.repository";
import { CheckoutParams, PaymentGatewayPort, WebhookResult } from "../ports/payment-gateway.port";
import { ConfirmTopUpResult, TopUpRecord, WalletTransactionRepository } from "../ports/wallet-transaction.repository";

export class FakeClock implements ClockPort {
  constructor(private current: Date = new Date("2026-01-01T00:00:00.000Z")) {}

  now(): Date {
    return this.current;
  }

  set(date: Date) {
    this.current = date;
  }
}

export class FakeCentralGateway implements CentralGatewayPort {
  authResponses: Array<{ mqttSiteId: string; payload: AuthResponsePayload }> = [];
  siteConfigs: Array<{ mqttSiteId: string; payload: SiteConfigPayload }> = [];
  stopCommands: Array<{ mqttSiteId: string; payload: StopCommandPayload }> = [];

  async publishAuthResponse(mqttSiteId: string, payload: AuthResponsePayload): Promise<void> {
    this.authResponses.push({ mqttSiteId, payload });
  }

  async publishSiteConfig(mqttSiteId: string, payload: SiteConfigPayload): Promise<void> {
    this.siteConfigs.push({ mqttSiteId, payload });
  }

  async publishStopCommand(mqttSiteId: string, payload: StopCommandPayload): Promise<void> {
    this.stopCommands.push({ mqttSiteId, payload });
  }

  otaCommands: Array<{ mqttSiteId: string; payload: OtaCommandPayload }> = [];

  async publishOtaCommand(mqttSiteId: string, payload: OtaCommandPayload): Promise<void> {
    this.otaCommands.push({ mqttSiteId, payload });
  }
}

export class FakeSiteRepository implements SiteRepository {
  private sites = new Map<string, SiteRecord>();
  statusUpdates: Array<{ siteId: string; status: string; lastSeenAt: Date }> = [];

  seed(site: SiteRecord) {
    this.sites.set(site.id, site);
  }

  async findById(siteId: string): Promise<SiteRecord | null> {
    return this.sites.get(siteId) ?? null;
  }

  async findByMqttSiteId(mqttSiteId: string): Promise<SiteRecord | null> {
    return [...this.sites.values()].find((s) => s.mqttSiteId === mqttSiteId) ?? null;
  }

  async findAll(): Promise<SiteRecord[]> {
    return [...this.sites.values()];
  }

  async updateCentralStatus(siteId: string, status: string, lastSeenAt: Date): Promise<void> {
    this.statusUpdates.push({ siteId, status, lastSeenAt });
    const site = this.sites.get(siteId);
    if (site) this.sites.set(siteId, site);
  }

  async updateConfig(siteId: string, patch: SiteConfigPatch): Promise<SiteRecord | null> {
    const site = this.sites.get(siteId);
    if (!site) return null;
    const updated = { ...site, ...patch };
    this.sites.set(siteId, updated);
    return updated;
  }

  fwVersionUpdates: Array<{ siteId: string; fwVersion: string }> = [];

  async updateCentralFwVersion(siteId: string, fwVersion: string): Promise<void> {
    this.fwVersionUpdates.push({ siteId, fwVersion });
    const site = this.sites.get(siteId);
    if (site) this.sites.set(siteId, { ...site, centralFwVersion: fwVersion });
  }
}

export class FakeUserRepository implements UserRepository {
  private users = new Map<string, UserRecord>();

  seed(user: UserRecord) {
    this.users.set(user.id, user);
  }

  async findById(userId: string): Promise<UserRecord | null> {
    return this.users.get(userId) ?? null;
  }

  async findAllBySite(siteId: string): Promise<UserRecord[]> {
    return [...this.users.values()].filter((u) => u.siteId === siteId);
  }
}

export class FakeChargerRepository implements ChargerRepository {
  private chargers: ChargerRecord[] = [];

  seed(charger: ChargerRecord) {
    this.chargers.push(charger);
  }

  async findBySiteAndChargerId(siteId: string, chargerId: number): Promise<ChargerRecord | null> {
    return this.chargers.find((c) => c.siteId === siteId && c.chargerId === chargerId) ?? null;
  }

  async findByUserId(userId: string): Promise<ChargerRecord | null> {
    return this.chargers.find((c) => c.userId === userId) ?? null;
  }

  async findAllBySite(siteId: string): Promise<ChargerRecord[]> {
    return this.chargers.filter((c) => c.siteId === siteId);
  }

  async update(siteId: string, chargerId: number, patch: ChargerPatch): Promise<ChargerRecord | null> {
    const index = this.chargers.findIndex((c) => c.siteId === siteId && c.chargerId === chargerId);
    if (index === -1) return null;
    const updated = { ...this.chargers[index], ...patch };
    this.chargers[index] = updated;
    return updated;
  }

  async create(input: CreateChargerInput): Promise<CreateChargerResult> {
    const exists = this.chargers.some((c) => c.siteId === input.siteId && c.chargerId === input.chargerId);
    if (exists) return { ok: false, reason: "already_exists" };
    const charger: ChargerRecord = {
      id: `charger-${this.chargers.length + 1}`,
      siteId: input.siteId,
      chargerId: input.chargerId,
      userId: input.userId ?? null,
      maxCurrentMa: input.maxCurrentMa,
      status: "enabled",
    };
    this.chargers.push(charger);
    return { ok: true, charger };
  }

  /** Inventario reportado por cargador, por "{siteId}:{chargerId}". */
  inventory = new Map<string, ChargerInventoryPatch>();

  async findDevicesBySite(siteId: string): Promise<ChargerDeviceRecord[]> {
    return this.chargers
      .filter((c) => c.siteId === siteId)
      .map((c) => {
        const inv = this.inventory.get(`${c.siteId}:${c.chargerId}`);
        return {
          ...c,
          fwVersion: inv?.fwVersion ?? null,
          online: inv?.online ?? false,
          lastState: inv?.lastState ?? null,
          mode: inv?.mode ?? null,
          lastSeenAt: inv?.lastSeenAt ?? null,
        };
      });
  }

  async updateInventory(siteId: string, chargerId: number, patch: ChargerInventoryPatch): Promise<boolean> {
    const exists = this.chargers.some((c) => c.siteId === siteId && c.chargerId === chargerId);
    if (!exists) return false;
    const key = `${siteId}:${chargerId}`;
    this.inventory.set(key, { ...this.inventory.get(key), ...patch });
    return true;
  }
}

export class FakeChargingSessionRepository implements ChargingSessionRepository {
  private openByKey = new Map<string, ChargingSessionRecord>();
  private closedByUser = new Map<string, ClosedSessionRecord[]>();
  private userByOpenSessionId = new Map<string, string>();
  private nextId = 1;
  private now: () => Date = () => new Date();
  settledSessions: SettleInput[] = [];
  private closedCentralIds = new Set<string>();

  async bindCentralSessionId(siteId: string, chargerId: number, centralSessionId: string): Promise<void> {
    const session = this.openByKey.get(`${siteId}:${chargerId}`);
    if (session && !session.centralSessionId) session.centralSessionId = centralSessionId;
  }

  async existsClosedWithCentralSessionId(siteId: string, chargerId: number, centralSessionId: string): Promise<boolean> {
    return this.closedCentralIds.has(`${siteId}:${chargerId}:${centralSessionId}`);
  }

  setClock(now: () => Date) {
    this.now = now;
  }

  async createOpen(input: OpenSessionInput): Promise<CreateOpenSessionResult> {
    const key = `${input.siteId}:${input.chargerId}`;
    if (this.openByKey.has(key)) {
      return { ok: false, reason: "already_open" };
    }
    const session: ChargingSessionRecord = {
      id: `session-${this.nextId++}`,
      siteId: input.siteId,
      chargerId: input.chargerId,
      userId: input.userId,
      startedAt: this.now(),
      grantedCurrentMa: input.grantedCurrentMa,
      grantedQuotaWh: input.grantedQuotaWh,
    };
    this.openByKey.set(key, session);
    this.userByOpenSessionId.set(key, input.userId);
    return { ok: true, session };
  }

  async findOpenByKey(siteId: string, chargerId: number): Promise<ChargingSessionRecord | null> {
    return this.openByKey.get(`${siteId}:${chargerId}`) ?? null;
  }

  async findOpenByUser(userId: string): Promise<ChargingSessionRecord | null> {
    return [...this.openByKey.values()].find((s) => s.userId === userId) ?? null;
  }

  async listByUser(userId: string, limit: number, offset: number): Promise<{ items: ClosedSessionRecord[]; total: number }> {
    const all = (this.closedByUser.get(userId) ?? []).slice().sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());
    return { items: all.slice(offset, offset + limit), total: all.length };
  }

  async settleAndClose(input: SettleInput): Promise<SettleResult> {
    const key = `${input.siteId}:${input.chargerId}`;
    const session = this.openByKey.get(key);
    if (!session) {
      return { ok: false, reason: "no_open_session" };
    }
    this.openByKey.delete(key);
    this.userByOpenSessionId.delete(key);
    this.settledSessions.push(input);
    if (input.centralSessionId) this.closedCentralIds.add(`${key}:${input.centralSessionId}`);

    const closed: ClosedSessionRecord = {
      id: session.id,
      startedAt: session.startedAt,
      endedAt: input.endedAt,
      totalEnergyWh: input.totalEnergyWh,
      costCents: input.costCents,
      endReason: input.endReason,
    };
    const existing = this.closedByUser.get(session.userId) ?? [];
    existing.push(closed);
    this.closedByUser.set(session.userId, existing);

    return { ok: true, sessionId: session.id };
  }

  async sumEnergyByChargerForSite(siteId: string): Promise<Record<number, number>> {
    const totals: Record<number, number> = {};
    for (const settled of this.settledSessions) {
      if (settled.siteId !== siteId) continue;
      totals[settled.chargerId] = (totals[settled.chargerId] ?? 0) + settled.totalEnergyWh;
    }
    return totals;
  }
}

export class FakeTelemetryRepository implements TelemetryRepository {
  recorded: Array<{ siteId: string; recordedAt: Date; readings: TelemetryReading[] }> = [];
  private now: () => Date = () => new Date();

  setClock(now: () => Date) {
    this.now = now;
  }

  async recordBatch(siteId: string, recordedAt: Date, readings: TelemetryReading[]): Promise<void> {
    this.recorded.push({ siteId, recordedAt, readings });
  }

  async findLatestForCharger(siteId: string, chargerId: number, sinceMs: number): Promise<LatestTelemetry | null> {
    const cutoff = this.now().getTime() - sinceMs;
    const matches = this.recorded
      .filter((batch) => batch.siteId === siteId && batch.recordedAt.getTime() >= cutoff)
      .flatMap((batch) => batch.readings.filter((r) => r.chargerId === chargerId).map((r) => ({ currentMa: r.currentMa, recordedAt: batch.recordedAt })))
      .sort((a, b) => b.recordedAt.getTime() - a.recordedAt.getTime());
    return matches[0] ?? null;
  }

  async sumEnergySince(siteId: string, chargerId: number, since: Date): Promise<number> {
    return this.recorded
      .filter((batch) => batch.siteId === siteId && batch.recordedAt.getTime() >= since.getTime())
      .flatMap((batch) => batch.readings.filter((r) => r.chargerId === chargerId))
      .reduce((sum, r) => sum + r.energyWhDelta, 0);
  }
}

export class FakePaymentGateway implements PaymentGatewayPort {
  checkouts: Array<{ reference: string; amountCents: number; redirectUrl: string }> = [];
  /** El test setea esto antes de llamar parseWebhookEvent para simular la respuesta del adapter real. */
  nextWebhookResult: WebhookResult | null = null;

  buildCheckout(input: { reference: string; amountCents: number; redirectUrl: string }): CheckoutParams {
    this.checkouts.push(input);
    return {
      publicKey: "pub_test_fake",
      amountCents: input.amountCents,
      currency: "COP",
      reference: input.reference,
      signature: "fake-signature",
      redirectUrl: input.redirectUrl,
    };
  }

  parseWebhookEvent(_rawBody: string, _headers: Record<string, string>): WebhookResult | null {
    return this.nextWebhookResult;
  }

  /** Transacciones que la pasarela "conoce", por id -- las que no estén acá devuelven null. */
  transactions = new Map<string, WebhookResult>();

  async fetchTransaction(providerTransactionId: string): Promise<WebhookResult | null> {
    return this.transactions.get(providerTransactionId) ?? null;
  }
}

export class FakeWalletTransactionRepository implements WalletTransactionRepository {
  private pending = new Map<string, { userId: string; amountCents: number; status: "pending" | "confirmed" | "failed" }>();

  async createPendingTopUp(input: { userId: string; amountCents: number; providerReference: string }): Promise<void> {
    this.pending.set(input.providerReference, { userId: input.userId, amountCents: input.amountCents, status: "pending" });
  }

  async findTopUp(providerReference: string): Promise<TopUpRecord | null> {
    const record = this.pending.get(providerReference);
    return record ? { ...record } : null;
  }

  async confirmTopUp(providerReference: string): Promise<ConfirmTopUpResult> {
    const record = this.pending.get(providerReference);
    if (!record) return { ok: false, reason: "not_found" };
    if (record.status !== "pending") return { ok: false, reason: "not_pending" };
    record.status = "confirmed";
    return { ok: true, userId: record.userId, amountCents: record.amountCents };
  }

  async markFailed(providerReference: string): Promise<void> {
    const record = this.pending.get(providerReference);
    if (record) record.status = "failed";
  }
}

export class FakeFirmwareReleaseRepository implements FirmwareReleaseRepository {
  private releases: FirmwareReleaseRecord[] = [];
  private now: () => Date = () => new Date();

  setClock(now: () => Date) {
    this.now = now;
  }

  seed(release: FirmwareReleaseRecord) {
    this.releases.push(release);
  }

  async create(input: CreateFirmwareReleaseInput): Promise<CreateFirmwareReleaseResult> {
    if (this.releases.some((r) => r.target === input.target && r.version === input.version && r.chip === input.chip)) {
      return { ok: false, reason: "already_exists" };
    }
    const release: FirmwareReleaseRecord = { id: `release-${this.releases.length + 1}`, createdAt: this.now(), ...input };
    this.releases.push(release);
    return { ok: true, release };
  }

  async findById(id: string): Promise<FirmwareReleaseRecord | null> {
    return this.releases.find((r) => r.id === id) ?? null;
  }

  async findByTargetVersionAndChip(target: FirmwareTarget, version: string, chip: string): Promise<FirmwareReleaseRecord | null> {
    return this.releases.find((r) => r.target === target && r.version === version && r.chip === chip) ?? null;
  }

  async findAll(): Promise<FirmwareReleaseRecord[]> {
    return this.releases.slice().sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }
}

export class FakeOtaDeploymentRepository implements OtaDeploymentRepository {
  rows: OtaDeploymentRecord[] = [];
  private nextId = 1;
  private now: () => Date = () => new Date();
  /** Versión por releaseId, para listBySite. */
  releaseVersions = new Map<string, string>();

  setClock(now: () => Date) {
    this.now = now;
  }

  async createBatch(input: CreateOtaDeploymentsInput): Promise<OtaDeploymentRecord[]> {
    const otaId = this.nextId;
    const created = input.chargerIds.map((chargerId) => {
      const row: OtaDeploymentRecord = {
        id: this.nextId++,
        otaId,
        siteId: input.siteId,
        releaseId: input.releaseId,
        target: input.target,
        chargerId,
        state: "pending",
        progressPct: 0,
        errorCode: 0,
        reportedVersion: null,
        createdAt: this.now(),
        updatedAt: this.now(),
      };
      return row;
    });
    this.rows.push(...created);
    return created.map((r) => ({ ...r }));
  }

  async findByOtaId(otaId: number): Promise<OtaDeploymentRecord[]> {
    return this.rows.filter((r) => r.otaId === otaId).map((r) => ({ ...r }));
  }

  async updateState(id: number, patch: OtaStatePatch): Promise<void> {
    const row = this.rows.find((r) => r.id === id);
    if (row) Object.assign(row, patch, { updatedAt: this.now() });
  }

  async listBySite(siteId: string, limit: number): Promise<OtaDeploymentWithRelease[]> {
    return this.rows
      .filter((r) => r.siteId === siteId)
      .sort((a, b) => b.id - a.id)
      .slice(0, limit)
      .map((r) => ({ ...r, releaseVersion: this.releaseVersions.get(r.releaseId) ?? "?" }));
  }
}

export class FakeFirmwareStorage implements FirmwareStoragePort {
  files = new Map<string, Uint8Array>();

  async save(key: string, bytes: Uint8Array): Promise<string> {
    this.files.set(key, bytes);
    return key;
  }

  async openReadStream(storagePath: string): Promise<NodeJS.ReadableStream | null> {
    const bytes = this.files.get(storagePath);
    return bytes ? Readable.from([Buffer.from(bytes)]) : null;
  }

  async remove(storagePath: string): Promise<void> {
    this.files.delete(storagePath);
  }
}

/** Firma "de juguete" legible en los asserts: sig = "sig-{releaseId}-{exp}". */
export class FakeFirmwareUrlSigner implements FirmwareUrlSignerPort {
  sign(releaseId: string, expiresAt: Date): string {
    const exp = Math.floor(expiresAt.getTime() / 1000);
    return `http://api.test/firmware/releases/${releaseId}/binary?exp=${exp}&sig=sig-${releaseId}-${exp}`;
  }

  verify(releaseId: string, exp: number, sig: string, now: Date): "ok" | "expired" | "invalid_signature" {
    if (sig !== `sig-${releaseId}-${exp}`) return "invalid_signature";
    if (exp * 1000 <= now.getTime()) return "expired";
    return "ok";
  }
}
