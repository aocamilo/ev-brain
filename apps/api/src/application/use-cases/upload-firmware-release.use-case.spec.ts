import { createHash } from "crypto";
import { UploadFirmwareReleaseUseCase } from "./upload-firmware-release.use-case";
import { FakeFirmwareReleaseRepository, FakeFirmwareStorage } from "../test-support/fakes";
import { MAX_FIRMWARE_BYTES } from "../../domain/firmware/firmware-release";

function espImage(size = 2048, chipId = 0): Uint8Array {
  const bytes = new Uint8Array(size);
  bytes[0] = 0xe9;
  bytes[1] = 0x05;
  bytes[12] = chipId; // esp_image_header_t.chip_id: 0 = ESP32, 9 = ESP32-S3
  return bytes;
}

function makeSut() {
  const releaseRepo = new FakeFirmwareReleaseRepository();
  const storage = new FakeFirmwareStorage();
  const useCase = new UploadFirmwareReleaseUseCase(releaseRepo, storage);
  return { useCase, releaseRepo, storage };
}

describe("UploadFirmwareReleaseUseCase", () => {
  it("stores the binary and persists a release with a server-side sha256", async () => {
    const { useCase, storage } = makeSut();
    const bytes = espImage();

    const result = await useCase.execute({ target: "central", version: "2.0.1", notes: " fix OTA ", bytes });

    const expectedSha = createHash("sha256").update(bytes).digest("hex");
    expect(result).toEqual({
      ok: true,
      release: expect.objectContaining({ target: "central", version: "2.0.1", sha256: expectedSha, sizeBytes: 2048, notes: "fix OTA", chip: "esp32" }),
    });
    if (!result.ok) throw new Error("unreachable");
    expect(storage.files.get(result.release.storagePath)).toBe(bytes);
  });

  it("stores empty notes as null", async () => {
    const { useCase } = makeSut();

    const result = await useCase.execute({ target: "charger", version: "1.0.0", notes: "   ", bytes: espImage() });

    expect(result).toEqual({ ok: true, release: expect.objectContaining({ notes: null }) });
  });

  it("rejects an image without the ESP32 magic byte and stores nothing", async () => {
    const { useCase, storage } = makeSut();
    const bytes = espImage();
    bytes[0] = 0x00;

    const result = await useCase.execute({ target: "central", version: "2.0.1", bytes });

    expect(result).toEqual({ ok: false, reason: "not_esp32_image" });
    expect(storage.files.size).toBe(0);
  });

  it("rejects an image larger than 4 MB", async () => {
    const { useCase } = makeSut();

    const result = await useCase.execute({ target: "central", version: "2.0.1", bytes: espImage(MAX_FIRMWARE_BYTES + 1) });

    expect(result).toEqual({ ok: false, reason: "image_too_large" });
  });

  it("rejects an unknown target", async () => {
    const { useCase } = makeSut();

    const result = await useCase.execute({ target: "substation", version: "2.0.1", bytes: espImage() });

    expect(result).toEqual({ ok: false, reason: "invalid_target" });
  });

  it("rejects a version that is not safe to use as a file name", async () => {
    const { useCase } = makeSut();

    const result = await useCase.execute({ target: "central", version: "../../x", bytes: espImage() });

    expect(result).toEqual({ ok: false, reason: "invalid_version" });
  });

  it("rejects a duplicate (target, version, chip) without writing a second file", async () => {
    const { useCase, storage } = makeSut();
    await useCase.execute({ target: "central", version: "2.0.1", bytes: espImage() });

    const result = await useCase.execute({ target: "central", version: "2.0.1", bytes: espImage(4096) });

    expect(result).toEqual({ ok: false, reason: "already_exists" });
    expect(storage.files.size).toBe(1);
  });

  it("allows the same version for a different target", async () => {
    const { useCase } = makeSut();
    await useCase.execute({ target: "central", version: "2.0.1", bytes: espImage() });

    const result = await useCase.execute({ target: "charger", version: "2.0.1", bytes: espImage() });

    expect(result.ok).toBe(true);
  });

  // Las placas de prueba (ESP32) y los equipos de la tienda (ESP32-S3) pueden
  // tener la misma versión: son dos imágenes distintas para el mismo destino.
  it("allows the same (target, version) for a different chip and records each chip", async () => {
    const { useCase } = makeSut();
    const s3 = await useCase.execute({ target: "central", version: "2.1.2", bytes: espImage(2048, 9) });
    const classic = await useCase.execute({ target: "central", version: "2.1.2", bytes: espImage(2048, 0) });

    expect(s3).toEqual({ ok: true, release: expect.objectContaining({ chip: "esp32s3" }) });
    expect(classic).toEqual({ ok: true, release: expect.objectContaining({ chip: "esp32" }) });
  });
});
