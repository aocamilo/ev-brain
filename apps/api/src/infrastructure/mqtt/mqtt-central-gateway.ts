import { Injectable } from "@nestjs/common";
import {
  AuthResponsePayload,
  CentralGatewayPort,
  OtaCommandPayload,
  SiteConfigPayload,
  StopCommandPayload,
} from "../../application/ports/central-gateway.port";
import { MqttConnectionService } from "./mqtt-connection.service";
import { buildTopic } from "./topics";

@Injectable()
export class MqttCentralGateway implements CentralGatewayPort {
  constructor(private readonly connection: MqttConnectionService) {}

  async publishAuthResponse(mqttSiteId: string, payload: AuthResponsePayload): Promise<void> {
    this.connection.publish(buildTopic("server_auth_response", mqttSiteId), JSON.stringify(payload), { qos: 1 });
  }

  async publishSiteConfig(mqttSiteId: string, payload: SiteConfigPayload): Promise<void> {
    this.connection.publish(buildTopic("central_config", mqttSiteId), JSON.stringify(payload), {
      qos: 1,
      retain: true,
    });
  }

  async publishStopCommand(mqttSiteId: string, payload: StopCommandPayload): Promise<void> {
    this.connection.publish(buildTopic("server_commands_stop", mqttSiteId), JSON.stringify(payload), { qos: 1 });
  }

  async publishOtaCommand(mqttSiteId: string, payload: OtaCommandPayload): Promise<void> {
    // QoS 1, NO retained: un comando OTA retenido se re-ejecutaría en cada
    // reconexión de la central.
    this.connection.publish(buildTopic("server_ota_command", mqttSiteId), JSON.stringify(payload), { qos: 1 });
  }
}
