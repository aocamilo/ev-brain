import { FirmwareTarget, OtaState } from "../../domain/firmware/firmware-release";

export interface OtaDeploymentRecord {
  id: number;
  /** El ota_id del protocolo MQTT -- compartido por todas las filas de un despliegue a "todos los cargadores". */
  otaId: number;
  siteId: string;
  releaseId: string;
  target: FirmwareTarget;
  /** null para la central. */
  chargerId: number | null;
  state: string;
  progressPct: number;
  errorCode: number;
  reportedVersion: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type OtaDeploymentWithRelease = OtaDeploymentRecord & { releaseVersion: string };

export interface CreateOtaDeploymentsInput {
  siteId: string;
  releaseId: string;
  target: FirmwareTarget;
  /** Una fila por elemento; null = la central. */
  chargerIds: Array<number | null>;
}

export interface OtaStatePatch {
  state: OtaState;
  progressPct: number;
  errorCode: number;
  reportedVersion: string | null;
}

export interface OtaDeploymentRepository {
  /**
   * Crea todas las filas en una transacción, compartiendo el mismo otaId
   * (= id de la primera fila). Devuelve las filas en el orden de chargerIds.
   */
  createBatch(input: CreateOtaDeploymentsInput): Promise<OtaDeploymentRecord[]>;
  findByOtaId(otaId: number): Promise<OtaDeploymentRecord[]>;
  updateState(id: number, patch: OtaStatePatch): Promise<void>;
  /** Más recientes primero. */
  listBySite(siteId: string, limit: number): Promise<OtaDeploymentWithRelease[]>;
}
