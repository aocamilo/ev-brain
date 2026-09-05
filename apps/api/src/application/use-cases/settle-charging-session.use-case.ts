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
}

/**
 * Dispara con sessions/events {event:"finished"} — el único evento que
 * publica firmware/central/app/orchestrator.py::_handle_stop_ack, sin
 * `reason` (de ahí el default "unknown"). Idempotente: si no hay sesión
 * abierta con esa clave, no hace nada — cubre tanto un evento huérfano como
 * una reentrega QoS 1 de un evento ya liquidado, indistinguibles desde acá.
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

    const session = await this.sessionRepo.findOpenByKey(site.id, input.chargerId);
    if (!session) return;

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
    });
  }
}
