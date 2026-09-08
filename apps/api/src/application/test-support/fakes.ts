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
  SiteConfigPayload,
  StopCommandPayload,
} from "../ports/central-gateway.port";
import { SiteConfigPatch, SiteRecord, SiteRepository } from "../ports/site.repository";
import { UserRecord, UserRepository } from "../ports/user.repository";
import { ChargerPatch, ChargerRecord, ChargerRepository, CreateChargerInput, CreateChargerResult } from "../ports/charger.repository";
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
import { ConfirmTopUpResult, WalletTransactionRepository } from "../ports/wallet-transaction.repository";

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
}

export class FakeChargingSessionRepository implements ChargingSessionRepository {
  private openByKey = new Map<string, ChargingSessionRecord>();
  private closedByUser = new Map<string, ClosedSessionRecord[]>();
  private userByOpenSessionId = new Map<string, string>();
  private nextId = 1;
  private now: () => Date = () => new Date();
  settledSessions: SettleInput[] = [];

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
}

export class FakeWalletTransactionRepository implements WalletTransactionRepository {
  private pending = new Map<string, { userId: string; amountCents: number; status: "pending" | "confirmed" | "failed" }>();

  async createPendingTopUp(input: { userId: string; amountCents: number; providerReference: string }): Promise<void> {
    this.pending.set(input.providerReference, { userId: input.userId, amountCents: input.amountCents, status: "pending" });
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
