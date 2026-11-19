/**
 * Dónde viven los binarios de firmware. Hoy disco local
 * (FIRMWARE_STORAGE_DIR); la interfaz está pensada para poder cambiarlo por
 * S3/GCS sin tocar los casos de uso -- de ahí que se hable de "keys" y no
 * de rutas.
 */
export interface FirmwareStoragePort {
  /** Guarda el binario bajo `key` y devuelve el storagePath a persistir. */
  save(key: string, bytes: Uint8Array): Promise<string>;
  /** Stream de lectura del binario, o null si ya no existe. */
  openReadStream(storagePath: string): Promise<NodeJS.ReadableStream | null>;
  remove(storagePath: string): Promise<void>;
}
