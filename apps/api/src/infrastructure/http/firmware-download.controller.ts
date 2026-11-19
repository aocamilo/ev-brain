import { Controller, ForbiddenException, Get, NotFoundException, Param, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import { GetFirmwareDownloadUseCase } from "../../application/use-cases/get-firmware-download.use-case";

/**
 * Descarga PÚBLICA del binario para la central (sin sesión, sin guards): la
 * autorización es el link firmado con HMAC + expiración que viaja en el
 * comando OTA. Content-Length explícito porque el cliente HTTP de la ESP32
 * (Update.begin) necesita el tamaño antes de empezar a escribir flash.
 */
@Controller("firmware")
export class FirmwareDownloadController {
  constructor(private readonly getDownload: GetFirmwareDownloadUseCase) {}

  @Get("releases/:id/binary")
  async download(@Param("id") id: string, @Query("exp") exp: string | undefined, @Query("sig") sig: string | undefined, @Res() res: Response) {
    const result = await this.getDownload.execute({ releaseId: id, exp: Number(exp), sig: sig ?? "" });
    if (!result.ok) {
      if (result.reason === "not_found") throw new NotFoundException(result.reason);
      throw new ForbiddenException(result.reason);
    }

    const { release, stream } = result;
    res.status(200);
    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("Content-Length", String(release.sizeBytes));
    res.setHeader("Content-Disposition", `attachment; filename="${release.target}-${release.version}.bin"`);
    res.setHeader("X-Firmware-Sha256", release.sha256);
    res.setHeader("Cache-Control", "no-store");
    stream.on("error", () => res.destroy());
    stream.pipe(res);
  }
}
