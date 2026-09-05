import { Module } from "@nestjs/common";
import { ApplicationModule } from "../../application/application.module";
import { MqttGatewayModule } from "./mqtt-gateway.module";
import { MqttRouterService } from "./mqtt-router.service";
import { SiteConfigPublisherService } from "./site-config-publisher.service";

@Module({
  imports: [MqttGatewayModule, ApplicationModule],
  providers: [MqttRouterService, SiteConfigPublisherService],
})
export class MqttModule {}
