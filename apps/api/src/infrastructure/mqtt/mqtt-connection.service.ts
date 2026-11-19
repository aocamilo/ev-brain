import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import mqtt, { MqttClient } from "mqtt";

export type MessageListener = (topic: string, payload: Buffer) => void;

/**
 * Conexión MQTT única de la app. clean:false + clientId fijo: si la API se
 * cae, el broker (con persistence true, ver infra/mosquitto/mosquitto.conf)
 * encola los QoS 1 en vez de perderlos -- son mensajes que implican dinero.
 *
 * client_id NUNCA debe ser un mqttSiteId real: la central usa su propio
 * site_id como client_id (ver firmware/central/main.py), y un client_id
 * duplicado hace que el broker expulse al que ya estaba conectado.
 */
@Injectable()
export class MqttConnectionService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MqttConnectionService.name);
  private client!: MqttClient;
  private readonly subscriptions: Array<{ topic: string; qos: 0 | 1 }> = [];
  private readonly listeners: MessageListener[] = [];

  constructor(private readonly config: ConfigService) {}

  onModuleInit() {
    const url = this.config.get<string>("MQTT_URL", "mqtt://localhost:1883");
    const clientId = this.config.get<string>("MQTT_CLIENT_ID", "ev-brain-api");

    this.client = mqtt.connect(url, { clientId, clean: false, reconnectPeriod: 2000 });

    this.client.on("connect", () => {
      // Nunca loguear la clave: MQTT_URL puede traer user:pass.
      this.logger.log(`conectado a ${url.replace(/\/\/([^:@/]+):[^@/]*@/, "//$1:***@")} como ${clientId}`);
      // Re-suscribir en cada conexión (no solo la primera) -- mismo
      // criterio que _ResubscribingClient en el firmware.
      for (const { topic, qos } of this.subscriptions) {
        this.client.subscribe(topic, { qos });
      }
    });

    this.client.on("message", (topic, payload) => {
      for (const listener of this.listeners) listener(topic, payload);
    });

    this.client.on("error", (err) => this.logger.error(`error mqtt: ${err.message}`));
    this.client.on("reconnect", () => this.logger.warn("reconectando al broker MQTT..."));
  }

  onModuleDestroy() {
    this.client?.end();
  }

  subscribe(topic: string, qos: 0 | 1 = 1) {
    this.subscriptions.push({ topic, qos });
    // Si ya estamos conectados, mqtt.js encola la suscripción hasta que lo
    // esté -- seguro llamarlo antes de que 'connect' haya disparado.
    this.client?.subscribe(topic, { qos });
  }

  onMessage(listener: MessageListener) {
    this.listeners.push(listener);
  }

  publish(topic: string, payload: string | Buffer, opts: { qos?: 0 | 1; retain?: boolean } = {}) {
    this.client.publish(topic, payload, { qos: opts.qos ?? 1, retain: opts.retain ?? false });
  }
}
