import { GetFirmwareDownloadUseCase } from "./get-firmware-download.use-case";
import { FakeClock, FakeFirmwareReleaseRepository, FakeFirmwareStorage, FakeFirmwareUrlSigner } from "../test-support/fakes";

const NOW = new Date("2026-01-01T10:00:00.000Z");
const EXP = NOW.getTime() / 1000 + 600;

async function makeSut() {
  const releaseRepo = new FakeFirmwareReleaseRepository();
  const storage = new FakeFirmwareStorage();
  const signer = new FakeFirmwareUrlSigner();
  const clock = new FakeClock(NOW);
  const storagePath = await storage.save("central/2.0.1.bin", new Uint8Array([0xe9, 1, 2, 3]));
  releaseRepo.seed({ id: "rel-1", target: "central", version: "2.0.1", sha256: "a".repeat(64), sizeBytes: 4, storagePath, notes: null, chip: "esp32s3", createdAt: NOW });
  const useCase = new GetFirmwareDownloadUseCase(releaseRepo, storage, signer, clock);
  return { useCase, storage, clock };
}

async function readAll(stream: NodeJS.ReadableStream): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk as Buffer));
  return Buffer.concat(chunks);
}

describe("GetFirmwareDownloadUseCase", () => {
  it("streams the binary for a valid, unexpired link", async () => {
    const { useCase } = await makeSut();

    const result = await useCase.execute({ releaseId: "rel-1", exp: EXP, sig: `sig-rel-1-${EXP}` });

    if (!result.ok) throw new Error(`expected ok, got ${result.reason}`);
    expect(result.release.sizeBytes).toBe(4);
    expect([...(await readAll(result.stream))]).toEqual([0xe9, 1, 2, 3]);
  });

  it("rejects a tampered signature", async () => {
    const { useCase } = await makeSut();

    expect(await useCase.execute({ releaseId: "rel-1", exp: EXP, sig: "deadbeef" })).toEqual({ ok: false, reason: "invalid_signature" });
  });

  it("rejects a link signed for another release", async () => {
    const { useCase } = await makeSut();

    expect(await useCase.execute({ releaseId: "rel-1", exp: EXP, sig: `sig-rel-2-${EXP}` })).toEqual({ ok: false, reason: "invalid_signature" });
  });

  it("rejects an expired link", async () => {
    const { useCase, clock } = await makeSut();
    clock.set(new Date((EXP + 1) * 1000));

    expect(await useCase.execute({ releaseId: "rel-1", exp: EXP, sig: `sig-rel-1-${EXP}` })).toEqual({ ok: false, reason: "expired" });
  });

  it("rejects a non-numeric exp", async () => {
    const { useCase } = await makeSut();

    expect(await useCase.execute({ releaseId: "rel-1", exp: Number.NaN, sig: "x" })).toEqual({ ok: false, reason: "invalid_signature" });
  });

  it("returns not_found when the binary is gone from storage", async () => {
    const { useCase, storage } = await makeSut();
    await storage.remove("central/2.0.1.bin");

    expect(await useCase.execute({ releaseId: "rel-1", exp: EXP, sig: `sig-rel-1-${EXP}` })).toEqual({ ok: false, reason: "not_found" });
  });
});
