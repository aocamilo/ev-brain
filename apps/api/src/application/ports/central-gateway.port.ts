/**
 * Único lugar que publica hacia la central por MQTT. Los payloads son
 * exactamente los que firmware/central/app/orchestrator.py espera recibir
 * (ver docs/20-protocolo-mqtt.md).
 */
export interface AuthResponsePayload {
  charger_id: number;
  authorized: boolean;
  max_current_ma?: number;
  quota_wh?: number;
  reason?: string;
}

export interface SiteConfigPayload {
  max_site_current_ma: number;
  safety_factor: number;
  static_fallback_current_ma: number;
  tariff_per_kwh: number;
}

export interface StopCommandPayload {
  charger_id: number;
  reason: string;
}

export interface CentralGatewayPort {
  publishAuthResponse(mqttSiteId: string, payload: AuthResponsePayload): Promise<void>;
  publishSiteConfig(mqttSiteId: string, payload: SiteConfigPayload): Promise<void>;
  publishStopCommand(mqttSiteId: string, payload: StopCommandPayload): Promise<void>;
}
