import { ListFirmwareReleasesUseCase } from "./list-firmware-releases.use-case";
import { FakeFirmwareReleaseRepository } from "../test-support/fakes";

describe("ListFirmwareReleasesUseCase", () => {
  it("lists releases newest first without exposing the storage path", async () => {
    const releaseRepo = new FakeFirmwareReleaseRepository();
    const base = { sha256: "a".repeat(64), sizeBytes: 10, storagePath: "central/x.bin", notes: null, chip: "esp32s3" };
    releaseRepo.seed({ id: "r1", target: "central", version: "1.0.0", createdAt: new Date("2026-01-01"), ...base });
    releaseRepo.seed({ id: "r2", target: "charger", version: "1.1.0", createdAt: new Date("2026-02-01"), ...base });

    const result = await new ListFirmwareReleasesUseCase(releaseRepo).execute();

    expect(result.map((r) => r.id)).toEqual(["r2", "r1"]);
    expect(result[0]).not.toHaveProperty("storagePath");
  });
});
