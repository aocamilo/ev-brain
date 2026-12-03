import { effectiveOtaState } from "../../domain/firmware/firmware-release";
import { ClockPort } from "../ports/clock.port";
import { OtaDeploymentRepository, OtaDeploymentWithRelease } from "../ports/ota-deployment.repository";

export const DEFAULT_OTA_DEPLOYMENTS_LIMIT = 50;

export class ListOtaDeploymentsUseCase {
  constructor(
    private readonly deploymentRepo: OtaDeploymentRepository,
    private readonly clock: ClockPort,
  ) {}

  async execute(siteId: string, limit = DEFAULT_OTA_DEPLOYMENTS_LIMIT): Promise<OtaDeploymentWithRelease[]> {
    const now = this.clock.now();
    const rows = await this.deploymentRepo.listBySite(siteId, limit);
    return rows.map((r) => ({ ...r, state: effectiveOtaState(r.state, r.updatedAt, now) }));
  }
}
