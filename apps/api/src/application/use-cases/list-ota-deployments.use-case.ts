import { OtaDeploymentRepository, OtaDeploymentWithRelease } from "../ports/ota-deployment.repository";

export const DEFAULT_OTA_DEPLOYMENTS_LIMIT = 50;

export class ListOtaDeploymentsUseCase {
  constructor(private readonly deploymentRepo: OtaDeploymentRepository) {}

  async execute(siteId: string, limit = DEFAULT_OTA_DEPLOYMENTS_LIMIT): Promise<OtaDeploymentWithRelease[]> {
    return this.deploymentRepo.listBySite(siteId, limit);
  }
}
