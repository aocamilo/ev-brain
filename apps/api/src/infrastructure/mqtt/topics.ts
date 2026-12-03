/**
 * Construcción y comparación de tópicos MQTT, puro — cero regex frágiles.
 * Ver docs/20-protocolo-mqtt.md para el catálogo completo.
 */

export type TopicKind =
  | "central_status"
  | "central_config"
  | "central_sessions_events"
  | "central_telemetry_batch"
  | "central_substation"
  | "central_alarms"
  | "central_ota_status"
  | "central_inventory"
  | "central_telemetry_detail"
  | "central_grid"
  | "server_auth_request"
  | "server_auth_response"
  | "server_commands_stop"
  | "server_ota_command";

const TEMPLATES: Record<TopicKind, string> = {
  central_status: "sites/{site_id}/central/status",
  central_config: "sites/{site_id}/central/config",
  central_sessions_events: "sites/{site_id}/central/sessions/events",
  central_telemetry_batch: "sites/{site_id}/central/telemetry/batch",
  central_substation: "sites/{site_id}/central/substation",
  central_alarms: "sites/{site_id}/central/alarms",
  central_ota_status: "sites/{site_id}/central/ota/status",
  central_inventory: "sites/{site_id}/central/inventory",
  central_telemetry_detail: "sites/{site_id}/central/telemetry/detail",
  central_grid: "sites/{site_id}/central/grid",
  server_auth_request: "sites/{site_id}/server/auth/request",
  server_auth_response: "sites/{site_id}/server/auth/response",
  server_commands_stop: "sites/{site_id}/server/commands/stop",
  server_ota_command: "sites/{site_id}/server/ota/command",
};

/** Patrón de suscripción con wildcard de sitio, p. ej. "sites/+/central/ota/status". */
export function topicPattern(kind: TopicKind): string {
  return TEMPLATES[kind].replace("{site_id}", "+");
}

export function buildTopic(kind: TopicKind, mqttSiteId: string): string {
  return TEMPLATES[kind].replace("{site_id}", mqttSiteId);
}

export function matchTopic(pattern: string, topic: string): boolean {
  const patternSegments = pattern.split("/");
  const topicSegments = topic.split("/");

  for (let i = 0; i < patternSegments.length; i++) {
    const segment = patternSegments[i];
    if (segment === "#") return true; // coincide con todo el resto
    if (i >= topicSegments.length) return false;
    if (segment !== "+" && segment !== topicSegments[i]) return false;
  }
  return patternSegments.length === topicSegments.length;
}

export function extractSiteId(topic: string): string | null {
  const segments = topic.split("/");
  return segments[0] === "sites" && segments.length > 1 ? segments[1] : null;
}
