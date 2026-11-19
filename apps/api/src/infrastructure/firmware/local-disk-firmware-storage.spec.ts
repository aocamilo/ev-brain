import { mkdtemp, readFile, rm } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { LocalDiskFirmwareStorage } from "./local-disk-firmware-storage";

async function readAll(stream: NodeJS.ReadableStream): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk as Buffer));
  return Buffer.concat(chunks);
}

describe("LocalDiskFirmwareStorage", () => {
  let dir: string;
  let storage: LocalDiskFirmwareStorage;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "fw-storage-"));
    storage = new LocalDiskFirmwareStorage(dir);
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("saves under the base dir and returns a relative storage path", async () => {
    const storagePath = await storage.save("central/2.0.1.bin", new Uint8Array([0xe9, 1]));

    expect(storagePath).toBe("central/2.0.1.bin");
    expect([...(await readFile(join(dir, "central/2.0.1.bin")))]).toEqual([0xe9, 1]);
  });

  it("streams a saved file back", async () => {
    const storagePath = await storage.save("charger/1.0.0.bin", new Uint8Array([0xe9, 7, 7]));

    const stream = await storage.openReadStream(storagePath);

    expect([...(await readAll(stream!))]).toEqual([0xe9, 7, 7]);
  });

  it("returns null for a missing file", async () => {
    expect(await storage.openReadStream("central/nope.bin")).toBeNull();
  });

  it("removes a file", async () => {
    const storagePath = await storage.save("central/x.bin", new Uint8Array([0xe9]));

    await storage.remove(storagePath);

    expect(await storage.openReadStream(storagePath)).toBeNull();
  });

  it("refuses keys that escape the base dir", async () => {
    await expect(storage.save("../evil.bin", new Uint8Array([1]))).rejects.toThrow(/fuera del directorio/);
  });
});
