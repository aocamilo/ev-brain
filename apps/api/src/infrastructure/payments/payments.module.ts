import { Module } from "@nestjs/common";
import { PAYMENT_GATEWAY } from "../../application/tokens";
import { WompiPaymentGateway } from "./wompi-payment-gateway";
import { loadWompiConfig } from "./wompi-config";

@Module({
  providers: [{ provide: PAYMENT_GATEWAY, useFactory: () => new WompiPaymentGateway(loadWompiConfig()) }],
  exports: [PAYMENT_GATEWAY],
})
export class PaymentsModule {}
