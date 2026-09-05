import { Module } from "@nestjs/common";
import { CENTRAL_GATEWAY } from "../../application/tokens";
import { MqttConnectionService } from "./mqtt-connection.service";
import { MqttCentralGateway } from "./mqtt-central-gateway";

/**
 * Solo la conexión y el gateway de publicación. El router (que además
 * necesita los casos de uso) vive en un módulo aparte para evitar un ciclo
 * de imports entre este módulo y ApplicationModule.
 */
@Module({
  providers: [MqttConnectionService, { provide: CENTRAL_GATEWAY, useClass: MqttCentralGateway }],
  exports: [MqttConnectionService, CENTRAL_GATEWAY],
})
export class MqttGatewayModule {}
