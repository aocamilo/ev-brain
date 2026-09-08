import { Module } from "@nestjs/common";
import { PersistenceModule } from "../infrastructure/persistence/persistence.module";
import { MqttGatewayModule } from "../infrastructure/mqtt/mqtt-gateway.module";
import { PaymentsModule } from "../infrastructure/payments/payments.module";
import {
  CENTRAL_GATEWAY,
  CHARGER_REPOSITORY,
  CHARGING_SESSION_REPOSITORY,
  CLOCK,
  PAYMENT_GATEWAY,
  SITE_REPOSITORY,
  TELEMETRY_REPOSITORY,
  USER_REPOSITORY,
  WALLET_TRANSACTION_REPOSITORY,
} from "./tokens";
import { AuthorizeChargeUseCase } from "./use-cases/authorize-charge.use-case";
import { SettleChargingSessionUseCase } from "./use-cases/settle-charging-session.use-case";
import { RecordTelemetryBatchUseCase } from "./use-cases/record-telemetry-batch.use-case";
import { RecordCentralStatusUseCase } from "./use-cases/record-central-status.use-case";
import { PublishSiteConfigUseCase } from "./use-cases/publish-site-config.use-case";
import { StopChargeUseCase } from "./use-cases/stop-charge.use-case";
import { GetResidentSummaryUseCase } from "./use-cases/get-resident-summary.use-case";
import { ListResidentSessionsUseCase } from "./use-cases/list-resident-sessions.use-case";
import { UpdateSiteConfigUseCase } from "./use-cases/update-site-config.use-case";
import { UpdateChargerUseCase } from "./use-cases/update-charger.use-case";
import { InitiateTopUpUseCase } from "./use-cases/initiate-top-up.use-case";
import { ConfirmTopUpUseCase } from "./use-cases/confirm-top-up.use-case";
import { CreateChargerUseCase } from "./use-cases/create-charger.use-case";
import { ListChargersUseCase } from "./use-cases/list-chargers.use-case";

/**
 * Los casos de uso son clases TS puras, sin @Injectable() ni decoradores de
 * Nest -- estos son "factory providers": Nest les inyecta los adaptadores
 * concretos (resueltos por token) al construirlos, pero la clase en sí no
 * sabe que Nest existe.
 */
@Module({
  imports: [PersistenceModule, MqttGatewayModule, PaymentsModule],
  providers: [
    {
      provide: PublishSiteConfigUseCase,
      useFactory: (siteRepo, gateway) => new PublishSiteConfigUseCase(siteRepo, gateway),
      inject: [SITE_REPOSITORY, CENTRAL_GATEWAY],
    },
    {
      provide: AuthorizeChargeUseCase,
      useFactory: (siteRepo, chargerRepo, userRepo, sessionRepo, gateway, clock) =>
        new AuthorizeChargeUseCase(siteRepo, chargerRepo, userRepo, sessionRepo, gateway, clock),
      inject: [SITE_REPOSITORY, CHARGER_REPOSITORY, USER_REPOSITORY, CHARGING_SESSION_REPOSITORY, CENTRAL_GATEWAY, CLOCK],
    },
    {
      provide: SettleChargingSessionUseCase,
      useFactory: (siteRepo, userRepo, sessionRepo, clock) =>
        new SettleChargingSessionUseCase(siteRepo, userRepo, sessionRepo, clock),
      inject: [SITE_REPOSITORY, USER_REPOSITORY, CHARGING_SESSION_REPOSITORY, CLOCK],
    },
    {
      provide: RecordTelemetryBatchUseCase,
      useFactory: (siteRepo, telemetryRepo, clock) => new RecordTelemetryBatchUseCase(siteRepo, telemetryRepo, clock),
      inject: [SITE_REPOSITORY, TELEMETRY_REPOSITORY, CLOCK],
    },
    {
      provide: RecordCentralStatusUseCase,
      useFactory: (siteRepo, publishSiteConfig, clock) =>
        new RecordCentralStatusUseCase(siteRepo, publishSiteConfig, clock),
      inject: [SITE_REPOSITORY, PublishSiteConfigUseCase, CLOCK],
    },
    {
      provide: StopChargeUseCase,
      useFactory: (siteRepo, chargerRepo, gateway) => new StopChargeUseCase(siteRepo, chargerRepo, gateway),
      inject: [SITE_REPOSITORY, CHARGER_REPOSITORY, CENTRAL_GATEWAY],
    },
    {
      provide: GetResidentSummaryUseCase,
      useFactory: (userRepo, siteRepo, chargerRepo, sessionRepo, telemetryRepo) =>
        new GetResidentSummaryUseCase(userRepo, siteRepo, chargerRepo, sessionRepo, telemetryRepo),
      inject: [USER_REPOSITORY, SITE_REPOSITORY, CHARGER_REPOSITORY, CHARGING_SESSION_REPOSITORY, TELEMETRY_REPOSITORY],
    },
    {
      provide: ListResidentSessionsUseCase,
      useFactory: (sessionRepo) => new ListResidentSessionsUseCase(sessionRepo),
      inject: [CHARGING_SESSION_REPOSITORY],
    },
    {
      provide: UpdateSiteConfigUseCase,
      useFactory: (siteRepo, publishSiteConfig) => new UpdateSiteConfigUseCase(siteRepo, publishSiteConfig),
      inject: [SITE_REPOSITORY, PublishSiteConfigUseCase],
    },
    {
      provide: UpdateChargerUseCase,
      useFactory: (chargerRepo) => new UpdateChargerUseCase(chargerRepo),
      inject: [CHARGER_REPOSITORY],
    },
    {
      provide: InitiateTopUpUseCase,
      useFactory: (gateway, walletRepo) =>
        new InitiateTopUpUseCase(
          gateway,
          walletRepo,
          process.env.WOMPI_REDIRECT_URL ?? `${process.env.WEB_ORIGIN ?? "http://localhost:5173"}/app`,
        ),
      inject: [PAYMENT_GATEWAY, WALLET_TRANSACTION_REPOSITORY],
    },
    {
      provide: ConfirmTopUpUseCase,
      useFactory: (gateway, walletRepo) => new ConfirmTopUpUseCase(gateway, walletRepo),
      inject: [PAYMENT_GATEWAY, WALLET_TRANSACTION_REPOSITORY],
    },
    {
      provide: CreateChargerUseCase,
      useFactory: (chargerRepo) => new CreateChargerUseCase(chargerRepo),
      inject: [CHARGER_REPOSITORY],
    },
    {
      provide: ListChargersUseCase,
      useFactory: (chargerRepo, sessionRepo) => new ListChargersUseCase(chargerRepo, sessionRepo),
      inject: [CHARGER_REPOSITORY, CHARGING_SESSION_REPOSITORY],
    },
  ],
  exports: [
    AuthorizeChargeUseCase,
    SettleChargingSessionUseCase,
    RecordTelemetryBatchUseCase,
    RecordCentralStatusUseCase,
    PublishSiteConfigUseCase,
    StopChargeUseCase,
    GetResidentSummaryUseCase,
    ListResidentSessionsUseCase,
    UpdateSiteConfigUseCase,
    UpdateChargerUseCase,
    InitiateTopUpUseCase,
    ConfirmTopUpUseCase,
    CreateChargerUseCase,
    ListChargersUseCase,
  ],
})
export class ApplicationModule {}
