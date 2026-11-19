import { ListOtaDeploymentsUseCase } from "./list-ota-deployments.use-case";
import { FakeOtaDeploymentRepository } from "../test-support/fakes";

describe("ListOtaDeploymentsUseCase", () => {
  it("lists only the site's deployments, newest first, with the release version", async () => {
    const repo = new FakeOtaDeploymentRepository();
    repo.releaseVersions.set("rel-1", "2.0.1");
    await repo.createBatch({ siteId: "site-1", releaseId: "rel-1", target: "central", chargerIds: [null] });
    await repo.createBatch({ siteId: "site-2", releaseId: "rel-1", target: "central", chargerIds: [null] });
    await repo.createBatch({ siteId: "site-1", releaseId: "rel-1", target: "charger", chargerIds: [1, 2] });

    const result = await new ListOtaDeploymentsUseCase(repo).execute("site-1");

    expect(result.map((r) => r.id)).toEqual([4, 3, 1]);
    expect(result[0].releaseVersion).toBe("2.0.1");
  });
});
