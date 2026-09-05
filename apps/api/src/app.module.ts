import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { PersistenceModule } from "./infrastructure/persistence/persistence.module";
import { MqttModule } from "./infrastructure/mqtt/mqtt.module";
import { HttpModule } from "./infrastructure/http/http.module";

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PersistenceModule,
    MqttModule,
    HttpModule,
  ],
})
export class AppModule {}
