import { createHmac, timingSafeEqual } from "crypto";
import { FirmwareUrlSignerPort } from "../../application/ports/firmware-url-signer.port";

/**
 * sig = hex(HMAC-SHA256(secret, "{releaseId}.{exp}")). El releaseId va en
 * el mensaje firmado para que un link no sirva para bajar OTRO release
 * cambiando el path.
 */
export class HmacFirmwareUrlSigner implements FirmwareUrlSignerPort {
  constructor(
    private readonly secret: string,
    private readonly publicApiBaseUrl: string,
  ) {}

  sign(releaseId: string, expiresAt: Date): string {
    const exp = Math.floor(expiresAt.getTime() / 1000);
    const sig = this.signature(releaseId, exp);
    return `${this.publicApiBaseUrl}/firmware/releases/${encodeURIComponent(releaseId)}/binary?exp=${exp}&sig=${sig}`;
  }

  verify(releaseId: string, exp: number, sig: string, now: Date): "ok" | "expired" | "invalid_signature" {
    if (!/^[0-9a-f]{64}$/.test(sig)) return "invalid_signature";
    const expected = Buffer.from(this.signature(releaseId, exp), "hex");
    if (!timingSafeEqual(expected, Buffer.from(sig, "hex"))) return "invalid_signature";
    if (exp * 1000 <= now.getTime()) return "expired";
    return "ok";
  }

  private signature(releaseId: string, exp: number): string {
    return createHmac("sha256", this.secret).update(`${releaseId}.${exp}`).digest("hex");
  }
}
