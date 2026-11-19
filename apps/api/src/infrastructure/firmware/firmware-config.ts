import { Logger } from "@nestjs/common";
import { randomBytes } from "crypto";
import { resolve } from "path";

export interface FirmwareConfig {
  /** Directorio donde se guardan los binarios (FIRMWARE_STORAGE_DIR, default ./var/firmware). */
  storageDir: string;
  /** Secreto HMAC de los links de descarga (FIRMWARE_URL_SECRET). */
  urlSecret: string;
  /**
   * Base pública de la API tal como la ve la CENTRAL, no el navegador: en
   * un conjunto sin salida a internet es la IP de LAN del servidor, p. ej.
   * http://192.168.1.10:3000 (ver docs/70-operacion-y-despliegue.md).
   */
  publicApiBaseUrl: string;
}

const logger = new Logger("FirmwareConfig");

/**
 * A diferencia de Wompi, no falla al arrancar si faltan variables: la OTA es
 * opcional para operar el sitio. Sin FIRMWARE_URL_SECRET se usa un secreto
 * aleatorio por proceso (los links firmados mueren al reiniciar la API), y
 * sin PUBLIC_API_BASE_URL se asume localhost -- que una ESP32 NO puede
 * alcanzar, de ahí el warning.
 */
export function loadFirmwareConfig(): FirmwareConfig {
  let urlSecret = process.env.FIRMWARE_URL_SECRET ?? "";
  if (!urlSecret) {
    urlSecret = randomBytes(32).toString("hex");
    logger.warn("FIRMWARE_URL_SECRET vacío: se usa un secreto aleatorio por proceso (los links OTA caducan al reiniciar la API)");
  }

  let publicApiBaseUrl = process.env.PUBLIC_API_BASE_URL ?? "";
  if (!publicApiBaseUrl) {
    publicApiBaseUrl = `http://localhost:${process.env.PORT ?? 3000}`;
    logger.warn(`PUBLIC_API_BASE_URL vacío: se usa ${publicApiBaseUrl}, que la central no puede alcanzar -- configurar la IP de LAN del servidor`);
  }

  return {
    storageDir: resolve(process.env.FIRMWARE_STORAGE_DIR || "./var/firmware"),
    urlSecret,
    publicApiBaseUrl: publicApiBaseUrl.replace(/\/+$/, ""),
  };
}
