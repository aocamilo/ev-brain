import { Injectable, OnModuleInit } from "@nestjs/common";
import { MqttConnectionService } from "./mqtt-connection.service";
import { decodePayloadForDisplay } from "./decode-payload-for-display";
import { extractSiteId } from "./topics";

export interface MqttLogEntry {
  topic: string;
  payload: string;
  receivedAt: string;
}

const MAX_ENTRIES_PER_SITE = 200;

/**
 * Feed de actividad MQTT cruda para el panel de admin -- puramente para
 * debug/visibilidad humana, no participa en ningún caso de uso. Vive
 * aparte de MqttRouterService (que sí dispara casos de uso) porque
 * MqttConnectionService ahora soporta múltiples listeners independientes.
 */
@Injectable()
export class MqttActivityLogService implements OnModuleInit {
  private readonly entriesBySite = new Map<string, MqttLogEntry[]>();

  constructor(private readonly connection: MqttConnectionService) {}

  onModuleInit() {
    this.connection.onMessage((topic, payload) => this.record(topic, payload));
    this.connection.subscribe("sites/+/#", 0);
  }

  private record(topic: string, payload: Buffer): void {
    const mqttSiteId = extractSiteId(topic);
    if (!mqttSiteId) return;

    const entry: MqttLogEntry = { topic, payload: decodePayloadForDisplay(topic, payload), receivedAt: new Date().toISOString() };
    const entries = this.entriesBySite.get(mqttSiteId) ?? [];
    entries.push(entry);
    if (entries.length > MAX_ENTRIES_PER_SITE) entries.shift();
    this.entriesBySite.set(mqttSiteId, entries);
  }

  getRecent(mqttSiteId: string, limit: number): MqttLogEntry[] {
    const entries = this.entriesBySite.get(mqttSiteId) ?? [];
    return entries.slice(-limit).reverse();
  }
}
