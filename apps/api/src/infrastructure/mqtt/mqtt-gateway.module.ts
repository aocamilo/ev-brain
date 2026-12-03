import { Module } from "@nestjs/common";
import { CENTRAL_GATEWAY } from "../../application/tokens";
import { MqttConnectionService } from "./mqtt-connection.service";
import { MqttCentralGateway } from "./mqtt-central-gateway";
import { MqttActivityLogService } from "./mqtt-activity-log.service";
import { ChargerTelemetryDetailService } from "./charger-telemetry-detail.service";
import { GridTelemetryService } from "./grid-telemetry.service";

/**
 * Solo la conexión y el gateway de publicación. El router (que además
 * necesita los casos de uso) vive en un módulo aparte para evitar un ciclo
 * de imports entre este módulo y ApplicationModule. MqttActivityLogService
 * vive acá porque solo depende de MqttConnectionService (sin casos de
 * uso) y el panel de admin (HttpModule) necesita poder inyectarlo. Mismo
 * motivo para ChargerTelemetryDetailService: lo alimenta el router y lo lee
 * el panel de admin.
 */
@Module({
  providers: [
    MqttConnectionService,
    MqttActivityLogService,
    ChargerTelemetryDetailService,
    GridTelemetryService,
    { provide: CENTRAL_GATEWAY, useClass: MqttCentralGateway },
  ],
  exports: [MqttConnectionService, MqttActivityLogService, ChargerTelemetryDetailService, GridTelemetryService, CENTRAL_GATEWAY],
})
export class MqttGatewayModule {}
