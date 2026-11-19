import { Module } from "@nestjs/common";
import { FIRMWARE_STORAGE, FIRMWARE_URL_SIGNER } from "../../application/tokens";
import { loadFirmwareConfig } from "./firmware-config";
import { HmacFirmwareUrlSigner } from "./hmac-firmware-url-signer";
import { LocalDiskFirmwareStorage } from "./local-disk-firmware-storage";

const FIRMWARE_CONFIG = Symbol("FirmwareConfig");

/** Almacenamiento de binarios + firma de links de descarga OTA. Cambiar a S3 = otro useFactory para FIRMWARE_STORAGE. */
@Module({
  providers: [
    { provide: FIRMWARE_CONFIG, useFactory: loadFirmwareConfig },
    { provide: FIRMWARE_STORAGE, useFactory: (config) => new LocalDiskFirmwareStorage(config.storageDir), inject: [FIRMWARE_CONFIG] },
    {
      provide: FIRMWARE_URL_SIGNER,
      useFactory: (config) => new HmacFirmwareUrlSigner(config.urlSecret, config.publicApiBaseUrl),
      inject: [FIRMWARE_CONFIG],
    },
  ],
  exports: [FIRMWARE_STORAGE, FIRMWARE_URL_SIGNER],
})
export class FirmwareModule {}
