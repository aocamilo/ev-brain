import { Module } from "@nestjs/common";
import {
  CHARGER_REPOSITORY,
  CHARGING_SESSION_REPOSITORY,
  CLOCK,
  SITE_REPOSITORY,
  TELEMETRY_REPOSITORY,
  USER_REPOSITORY,
  WALLET_TRANSACTION_REPOSITORY,
} from "../../application/tokens";
import { PrismaModule } from "./prisma.module";
import { SitePrismaRepository } from "./repositories/site.prisma-repository";
import { UserPrismaRepository } from "./repositories/user.prisma-repository";
import { ChargerPrismaRepository } from "./repositories/charger.prisma-repository";
import { ChargingSessionPrismaRepository } from "./repositories/charging-session.prisma-repository";
import { TelemetryPrismaRepository } from "./repositories/telemetry.prisma-repository";
import { WalletTransactionPrismaRepository } from "./repositories/wallet-transaction.prisma-repository";
import { RealClock } from "../real-clock";

@Module({
  imports: [PrismaModule],
  providers: [
    { provide: SITE_REPOSITORY, useClass: SitePrismaRepository },
    { provide: USER_REPOSITORY, useClass: UserPrismaRepository },
    { provide: CHARGER_REPOSITORY, useClass: ChargerPrismaRepository },
    { provide: CHARGING_SESSION_REPOSITORY, useClass: ChargingSessionPrismaRepository },
    { provide: TELEMETRY_REPOSITORY, useClass: TelemetryPrismaRepository },
    { provide: WALLET_TRANSACTION_REPOSITORY, useClass: WalletTransactionPrismaRepository },
    { provide: CLOCK, useClass: RealClock },
  ],
  exports: [
    SITE_REPOSITORY,
    USER_REPOSITORY,
    CHARGER_REPOSITORY,
    CHARGING_SESSION_REPOSITORY,
    TELEMETRY_REPOSITORY,
    WALLET_TRANSACTION_REPOSITORY,
    CLOCK,
  ],
})
export class PersistenceModule {}
