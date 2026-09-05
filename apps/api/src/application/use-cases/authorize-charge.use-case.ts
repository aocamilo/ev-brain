import { decide } from "../../domain/authorization/authorization-policy";
import { AuthorizationDecision } from "../../domain/authorization/authorization-decision";
import { SiteRepository, SiteRecord } from "../ports/site.repository";
import { ChargerRepository, ChargerRecord } from "../ports/charger.repository";
import { UserRepository } from "../ports/user.repository";
import { ChargingSessionRepository } from "../ports/charging-session.repository";
import { CentralGatewayPort } from "../ports/central-gateway.port";
import { ClockPort } from "../ports/clock.port";

export type AuthorizeChargeInput =
  | { source: "mqtt"; mqttSiteId: string; chargerId: number }
  | { source: "rest"; userId: string };

/**
 * Compartido por el flujo MQTT (auth/request de la central) y el REST
 * (POST /me/charger/start) — ver docs/50-algoritmo-reparto-carga.md. La
 * central real acepta un auth/response no solicitado sin exigir que haya
 * habido un auth/request previo (verificado en
 * firmware/central/app/orchestrator.py::on_auth_response), así que ambos
 * orígenes convergen en el mismo caso de uso sin distinción de tratamiento
 * más allá de cómo se resuelve el cargador.
 */
export class AuthorizeChargeUseCase {
  constructor(
    private readonly siteRepo: SiteRepository,
    private readonly chargerRepo: ChargerRepository,
    private readonly userRepo: UserRepository,
    private readonly sessionRepo: ChargingSessionRepository,
    private readonly gateway: CentralGatewayPort,
    private readonly clock: ClockPort,
  ) {}

  async execute(input: AuthorizeChargeInput): Promise<AuthorizationDecision> {
    const resolved = await this.resolve(input);
    if (!resolved) {
      return { authorized: false, reason: input.source === "mqtt" ? "unknown_site" : "no_charger_assigned" };
    }
    const { site, charger } = resolved;

    if (!charger) {
      const decision: AuthorizationDecision = { authorized: false, reason: "charger_not_registered" };
      await this.publish(site, input, decision);
      return decision;
    }

    const user = charger.userId ? await this.userRepo.findById(charger.userId) : null;
    if (!user) {
      const decision: AuthorizationDecision = { authorized: false, reason: "charger_unassigned" };
      await this.publish(site, input, decision);
      return decision;
    }

    const policyDecision = decide({
      chargerStatus: charger.status,
      chargerMaxCurrentMa: charger.maxCurrentMa,
      balanceCents: user.balanceCents,
      pricePerKwhCents: site.pricePerKwhCents,
    });

    const finalDecision = await this.finalize(site, charger, user.id, policyDecision);
    await this.publish(site, input, finalDecision, charger.chargerId);
    return finalDecision;
  }

  private async finalize(
    site: SiteRecord,
    charger: ChargerRecord,
    userId: string,
    decision: AuthorizationDecision,
  ): Promise<AuthorizationDecision> {
    if (!decision.authorized) return decision;

    const created = await this.sessionRepo.createOpen({
      siteId: site.id,
      chargerRefId: charger.id,
      chargerId: charger.chargerId,
      userId,
      grantedCurrentMa: decision.maxCurrentMa,
      grantedQuotaWh: decision.quotaWh,
    });

    if (!created.ok) {
      return { authorized: false, reason: "already_charging" };
    }
    return decision;
  }

  private async resolve(
    input: AuthorizeChargeInput,
  ): Promise<{ site: SiteRecord; charger: ChargerRecord | null } | null> {
    if (input.source === "mqtt") {
      const site = await this.siteRepo.findByMqttSiteId(input.mqttSiteId);
      if (!site) return null;
      const charger = await this.chargerRepo.findBySiteAndChargerId(site.id, input.chargerId);
      return { site, charger };
    }

    const charger = await this.chargerRepo.findByUserId(input.userId);
    if (!charger) return null;
    const site = await this.siteRepo.findById(charger.siteId);
    if (!site) return null;
    return { site, charger };
  }

  private async publish(
    site: SiteRecord,
    input: AuthorizeChargeInput,
    decision: AuthorizationDecision,
    resolvedChargerId?: number,
  ): Promise<void> {
    const chargerId = resolvedChargerId ?? (input.source === "mqtt" ? input.chargerId : undefined);
    if (chargerId === undefined) return; // REST sin cargador resuelto: nada que publicar

    if (decision.authorized) {
      await this.gateway.publishAuthResponse(site.mqttSiteId, {
        charger_id: chargerId,
        authorized: true,
        max_current_ma: decision.maxCurrentMa,
        quota_wh: decision.quotaWh,
      });
    } else {
      await this.gateway.publishAuthResponse(site.mqttSiteId, {
        charger_id: chargerId,
        authorized: false,
        reason: decision.reason,
      });
    }
  }
}
