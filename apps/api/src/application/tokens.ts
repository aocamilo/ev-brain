/**
 * Símbolos de inyección para los puertos. Los casos de uso son clases TS
 * puras (sin decoradores de Nest) por diseño — estos tokens son lo que le
 * permite a Nest wireearlos con adaptadores concretos sin que el dominio ni
 * la aplicación sepan que Nest existe.
 */
export const SITE_REPOSITORY = Symbol("SiteRepository");
export const USER_REPOSITORY = Symbol("UserRepository");
export const CHARGER_REPOSITORY = Symbol("ChargerRepository");
export const CHARGING_SESSION_REPOSITORY = Symbol("ChargingSessionRepository");
export const TELEMETRY_REPOSITORY = Symbol("TelemetryRepository");
export const CENTRAL_GATEWAY = Symbol("CentralGatewayPort");
export const CLOCK = Symbol("ClockPort");
export const PAYMENT_GATEWAY = Symbol("PaymentGatewayPort");
export const WALLET_TRANSACTION_REPOSITORY = Symbol("WalletTransactionRepository");
export const FIRMWARE_RELEASE_REPOSITORY = Symbol("FirmwareReleaseRepository");
export const OTA_DEPLOYMENT_REPOSITORY = Symbol("OtaDeploymentRepository");
export const FIRMWARE_STORAGE = Symbol("FirmwareStoragePort");
export const FIRMWARE_URL_SIGNER = Symbol("FirmwareUrlSignerPort");
