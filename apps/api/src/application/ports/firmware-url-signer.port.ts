/**
 * Links de descarga firmados para que la central baje el binario por HTTP
 * sin credenciales de usuario: HMAC sobre (releaseId, exp). El dispositivo
 * no tiene sesión de Better Auth -- la firma ES la autorización.
 */
export interface FirmwareUrlSignerPort {
  /** URL absoluta (debe ser alcanzable desde la LAN del conjunto). */
  sign(releaseId: string, expiresAt: Date): string;
  /** `exp` en segundos unix, `sig` en hex, tal como llegan en el query string. */
  verify(releaseId: string, exp: number, sig: string, now: Date): "ok" | "expired" | "invalid_signature";
}
