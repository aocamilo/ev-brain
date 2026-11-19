/**
 * Habla el protocolo MQTT byte a byte, igual que la central real —
 * equivalente en Node a firmware/simulator/host_simulator.py, que
 * encontró 3 bugs reales en el firmware corriendo contra la Central real.
 * Client-id SIEMPRE distinto de cualquier mqttSiteId real: la central usa
 * su propio site_id como client_id (main.py), y un client_id duplicado
 * hace que el broker expulse al que ya estaba conectado (hallazgo #9 del
 * plan).
 */
import mqtt, { MqttClient } from "mqtt";

export class FakeCentral {
  private client!: MqttClient;
  private readonly messages: Array<{ topic: string; payload: Buffer }> = [];

  constructor(
    private readonly mqttSiteId: string,
    private readonly mqttUrl: string = "mqtt://localhost:1883",
  ) {}

  async connect(): Promise<void> {
    this.client = mqtt.connect(this.mqttUrl, {
      clientId: `fake-central-${this.mqttSiteId}-${Date.now()}`,
    });
    await new Promise<void>((resolve, reject) => {
      this.client.once("connect", () => resolve());
      this.client.once("error", reject);
    });
    this.client.on("message", (topic, payload) => this.messages.push({ topic, payload }));
  }

  async subscribeToServerTopics(): Promise<void> {
    await this.subscribe(`sites/${this.mqttSiteId}/server/auth/response`);
    await this.subscribe(`sites/${this.mqttSiteId}/central/config`);
    await this.subscribe(`sites/${this.mqttSiteId}/server/commands/stop`);
  }

  async publishStatus(state: "online" | "offline"): Promise<void> {
    await this.publish(`sites/${this.mqttSiteId}/central/status`, JSON.stringify({ state }), {
      qos: 1,
      retain: true,
    });
  }

  async publishAuthRequest(chargerId: number): Promise<void> {
    await this.publish(
      `sites/${this.mqttSiteId}/server/auth/request`,
      JSON.stringify({ charger_id: chargerId }),
      { qos: 1 },
    );
  }

  async publishTelemetryBatch(readings: Array<[number, number, number]>): Promise<void> {
    const buf = Buffer.alloc(2 + readings.length * 6);
    buf.writeUInt16LE(readings.length, 0);
    readings.forEach(([chargerId, currentMa, energyWhDelta], i) => {
      const offset = 2 + i * 6;
      buf.writeUInt16LE(chargerId, offset);
      buf.writeUInt16LE(currentMa, offset + 2);
      buf.writeUInt16LE(energyWhDelta, offset + 4);
    });
    await this.publish(`sites/${this.mqttSiteId}/central/telemetry/batch`, buf, { qos: 0 });
  }

  async publishSessionFinished(chargerId: number, totalEnergyWh: number): Promise<void> {
    await this.publish(
      `sites/${this.mqttSiteId}/central/sessions/events`,
      JSON.stringify({ charger_id: chargerId, event: "finished", total_energy_wh: totalEnergyWh }),
      { qos: 1 },
    );
  }

  async subscribeToOtaCommands(): Promise<void> {
    await this.subscribe(`sites/${this.mqttSiteId}/server/ota/command`);
  }

  /** JSON arbitrario bajo sites/{site}/{suffix} -- para los tópicos OTA/inventario. */
  async publishJson(topicSuffix: string, payload: unknown, opts: { qos: 0 | 1; retain?: boolean } = { qos: 1 }): Promise<void> {
    await this.publish(`sites/${this.mqttSiteId}/${topicSuffix}`, JSON.stringify(payload), opts);
  }

  async waitForMessage(topicSuffix: string, timeoutMs = 4000): Promise<{ topic: string; payload: Buffer }> {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const found = this.messages.find((m) => m.topic.endsWith(topicSuffix));
      if (found) return found;
      await sleep(50);
    }
    throw new Error(`timeout esperando un mensaje en .../${topicSuffix}`);
  }

  messagesOn(topicSuffix: string): Array<{ topic: string; payload: Buffer }> {
    return this.messages.filter((m) => m.topic.endsWith(topicSuffix));
  }

  async disconnect(): Promise<void> {
    return new Promise((resolve) => this.client.end(false, {}, () => resolve()));
  }

  private subscribe(topic: string): Promise<void> {
    return new Promise((resolve, reject) =>
      this.client.subscribe(topic, { qos: 1 }, (err) => (err ? reject(err) : resolve())),
    );
  }

  private publish(topic: string, payload: string | Buffer, opts: { qos: 0 | 1; retain?: boolean }): Promise<void> {
    return new Promise((resolve, reject) =>
      this.client.publish(topic, payload, opts, (err) => (err ? reject(err) : resolve())),
    );
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
