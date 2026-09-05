import { costCentsFor } from "../../domain/tariff/energy-pricing";
import { UserRepository } from "../ports/user.repository";
import { SiteRepository } from "../ports/site.repository";
import { ChargerRepository } from "../ports/charger.repository";
import { ChargingSessionRepository } from "../ports/charging-session.repository";
import { TelemetryRepository } from "../ports/telemetry.repository";

// Empata con la ventana de telemetría de la central (cada 5s) — una lectura
// más vieja que esto no cuenta como "en vivo" (ver docs/20-protocolo-mqtt.md).
const LIVE_WINDOW_MS = 30_000;

export interface ResidentSummary {
  user: { id: string; email: string; name: string; role: string; balanceCents: number };
  site: { pricePerKwhCents: number; centralStatus: string };
  charger: { chargerId: number; status: string; maxCurrentMa: number } | null;
  activeSession: {
    id: string;
    startedAt: Date;
    grantedCurrentMa: number;
    grantedQuotaWh: number;
    energyWhEstimated: number;
    costCentsEstimated: number;
  } | null;
  live: { currentMa: number; recordedAt: Date } | null;
}

/**
 * Una sola llamada con todo lo que necesita el dashboard del residente —
 * con polling cada 5s, tres queries separadas serían tres round-trips y
 * tres estados de carga desincronizados.
 */
export class GetResidentSummaryUseCase {
  constructor(
    private readonly userRepo: UserRepository,
    private readonly siteRepo: SiteRepository,
    private readonly chargerRepo: ChargerRepository,
    private readonly sessionRepo: ChargingSessionRepository,
    private readonly telemetryRepo: TelemetryRepository,
  ) {}

  async execute(userId: string): Promise<ResidentSummary | null> {
    const user = await this.userRepo.findById(userId);
    if (!user) return null;

    const site = await this.siteRepo.findById(user.siteId);
    if (!site) return null;

    const charger = await this.chargerRepo.findByUserId(userId);

    let activeSession: ResidentSummary["activeSession"] = null;
    let live: ResidentSummary["live"] = null;

    if (charger) {
      const openSession = await this.sessionRepo.findOpenByUser(userId);
      if (openSession) {
        // energyWhEstimated NO es autoritativo para facturar (ver
        // record-telemetry-batch.use-case.ts) -- el cobro real sale de
        // sessions/events. Esto es solo para mostrar un estimado en vivo.
        const energyWhEstimated = await this.telemetryRepo.sumEnergySince(
          site.id,
          charger.chargerId,
          openSession.startedAt,
        );
        activeSession = {
          id: openSession.id,
          startedAt: openSession.startedAt,
          grantedCurrentMa: openSession.grantedCurrentMa,
          grantedQuotaWh: openSession.grantedQuotaWh,
          energyWhEstimated,
          costCentsEstimated: costCentsFor(energyWhEstimated, site.pricePerKwhCents),
        };
      }

      live = await this.telemetryRepo.findLatestForCharger(site.id, charger.chargerId, LIVE_WINDOW_MS);
    }

    return {
      user: { id: user.id, email: user.email, name: user.name, role: user.role, balanceCents: user.balanceCents },
      site: { pricePerKwhCents: site.pricePerKwhCents, centralStatus: site.centralStatus },
      charger: charger ? { chargerId: charger.chargerId, status: charger.status, maxCurrentMa: charger.maxCurrentMa } : null,
      activeSession,
      live,
    };
  }
}
