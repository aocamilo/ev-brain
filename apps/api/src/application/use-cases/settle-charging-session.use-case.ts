import { settle } from "../../domain/charging-session/charging-session";
import { SiteRepository } from "../ports/site.repository";
import { UserRepository } from "../ports/user.repository";
import { ChargingSessionRepository } from "../ports/charging-session.repository";
import { ClockPort } from "../ports/clock.port";

export interface SettleChargingSessionInput {
  mqttSiteId: string;
  chargerId: number;
  totalEnergyWh: number;
  endReason?: string;
  /** session_id de la central (firmware v2). Ausente o "0" = central sin session_id. */
  centralSessionId?: string;
}

export interface RecordSessionStartedInput {
  mqttSiteId: string;
  chargerId: number;
  centralSessionId: string;
}

function normalizeCentralSessionId(id: string | undefined): string | undefined {
  return id && id !== "0" ? id : undefined;
}

/**
 * Dispara con sessions/events {event:"finished"} — el único evento que
 * publica firmware/central/app/orchestrator.py::_handle_stop_ack, sin
 * `reason` (de ahí el default "unknown"). Idempotente: si no hay sesión
 * abierta con esa clave, no hace nada — cubre tanto un evento huérfano como
 * una reentrega QoS 1 de un evento ya liquidado, indistinguibles desde acá.
 *
 * Con firmware v2 (firmware/pintuev-arduino) el evento trae session_id: un
 * "finished" reenviado tras una reconexión podría llegar cuando el residente
 * ya abrió OTRA sesión en el mismo cargador, y la clave (site, charger) sola
 * la liquidaría con la energía de la anterior. Por eso: se descarta si ese
 * session_id ya se liquidó, o si la sesión abierta está ligada (por
 * "started") a otro session_id.
 */
export class SettleChargingSessionUseCase {
  constructor(
    private readonly siteRepo: SiteRepository,
    private readonly userRepo: UserRepository,
    private readonly sessionRepo: ChargingSessionRepository,
    private readonly clock: ClockPort,
  ) {}

  async execute(input: SettleChargingSessionInput): Promise<void> {
    const site = await this.siteRepo.findByMqttSiteId(input.mqttSiteId);
    if (!site) return;

    const centralSessionId = normalizeCentralSessionId(input.centralSessionId);
    if (
      centralSessionId &&
      (await this.sessionRepo.existsClosedWithCentralSessionId(site.id, input.chargerId, centralSessionId))
    ) {
      return; // duplicado de una sesión ya liquidada
    }

    const session = await this.sessionRepo.findOpenByKey(site.id, input.chargerId);
    if (!session) return;
    if (centralSessionId && session.centralSessionId && session.centralSessionId !== centralSessionId) {
      return; // finished atrasado de otra sesión de la central
    }

    const user = await this.userRepo.findById(session.userId);
    const availableBalanceCents = user?.balanceCents ?? 0;

    const { costCents } = settle({
      totalEnergyWh: input.totalEnergyWh,
      pricePerKwhCents: site.pricePerKwhCents,
      availableBalanceCents,
    });

    await this.sessionRepo.settleAndClose({
      siteId: site.id,
      chargerId: input.chargerId,
      endedAt: this.clock.now(),
      totalEnergyWh: input.totalEnergyWh,
      costCents,
      endReason: input.endReason ?? "unknown",
      ...(centralSessionId ? { centralSessionId } : {}),
    });
  }

  /** sessions/events {event:"started", session_id}: liga la sesión abierta al id de la central. */
  async recordStarted(input: RecordSessionStartedInput): Promise<void> {
    const centralSessionId = normalizeCentralSessionId(input.centralSessionId);
    if (!centralSessionId) return;
    const site = await this.siteRepo.findByMqttSiteId(input.mqttSiteId);
    if (!site) return;
    await this.sessionRepo.bindCentralSessionId(site.id, input.chargerId, centralSessionId);
  }
}
