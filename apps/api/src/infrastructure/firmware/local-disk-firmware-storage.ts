import { createReadStream } from "fs";
import { mkdir, rm, stat, writeFile } from "fs/promises";
import { dirname, join, relative, resolve, sep } from "path";
import { FirmwareStoragePort } from "../../application/ports/firmware-storage.port";

/**
 * Binarios en disco local bajo un directorio base. storagePath es relativo a
 * ese directorio -- así mover el directorio (o migrar a S3 usando el mismo
 * string como key) no obliga a reescribir filas.
 */
export class LocalDiskFirmwareStorage implements FirmwareStoragePort {
  constructor(private readonly baseDir: string) {}

  async save(key: string, bytes: Uint8Array): Promise<string> {
    const fullPath = this.resolveInside(key);
    await mkdir(dirname(fullPath), { recursive: true });
    await writeFile(fullPath, bytes);
    return relative(this.baseDir, fullPath).split(sep).join("/");
  }

  async openReadStream(storagePath: string): Promise<NodeJS.ReadableStream | null> {
    const fullPath = this.resolveInside(storagePath);
    try {
      const info = await stat(fullPath);
      if (!info.isFile()) return null;
    } catch {
      return null;
    }
    return createReadStream(fullPath);
  }

  async remove(storagePath: string): Promise<void> {
    await rm(this.resolveInside(storagePath), { force: true });
  }

  /** Defensa en profundidad contra path traversal (la versión ya se valida en el dominio). */
  private resolveInside(key: string): string {
    const base = resolve(this.baseDir);
    const fullPath = resolve(base, key);
    if (fullPath !== base && !fullPath.startsWith(base + sep)) {
      throw new Error(`storage key fuera del directorio de firmware: ${key}`);
    }
    return join(fullPath);
  }
}
