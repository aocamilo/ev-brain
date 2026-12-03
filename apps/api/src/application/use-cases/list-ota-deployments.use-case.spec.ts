import { ListOtaDeploymentsUseCase } from "./list-ota-deployments.use-case";
import { FakeOtaDeploymentRepository } from "../test-support/fakes";

describe("ListOtaDeploymentsUseCase", () => {
  it("lists only the site's deployments, newest first, with the release version", async () => {
    const repo = new FakeOtaDeploymentRepository();
    repo.releaseVersions.set("rel-1", "2.0.1");
    await repo.createBatch({ siteId: "site-1", releaseId: "rel-1", target: "central", chargerIds: [null] });
    await repo.createBatch({ siteId: "site-2", releaseId: "rel-1", target: "central", chargerIds: [null] });
    await repo.createBatch({ siteId: "site-1", releaseId: "rel-1", target: "charger", chargerIds: [1, 2] });

    const result = await new ListOtaDeploymentsUseCase(repo, { now: () => new Date() }).execute("site-1");

    expect(result.map((r) => r.id)).toEqual([4, 3, 1]);
    expect(result[0].releaseVersion).toBe("2.0.1");
  });

  it("shows a pending/downloading deployment with no news for 15 min as timed_out, without touching the row", async () => {
    const repo = new FakeOtaDeploymentRepository();
    await repo.createBatch({ siteId: "site-1", releaseId: "rel-1", target: "charger", chargerIds: [1, 2, 3] });
    const [a, b, c] = await repo.listBySite("site-1", 10);
    const t0 = a.updatedAt.getTime();
    await repo.updateState(b.id, { state: "downloading", progressPct: 40, errorCode: 0, reportedVersion: null });
    await repo.updateState(c.id, { state: "success", progressPct: 100, errorCode: 0, reportedVersion: "2.0.1" });

    const at = (ms: number) => ({ now: () => new Date(t0 + ms) });
    const fresh = await new ListOtaDeploymentsUseCase(repo, at(14 * 60_000)).execute("site-1");
    expect(fresh.map((r) => r.state).sort()).toEqual(["downloading", "pending", "success"]);

    const stale = await new ListOtaDeploymentsUseCase(repo, at(16 * 60_000)).execute("site-1");
    expect(stale.find((r) => r.id === a.id)?.state).toBe("timed_out");
    expect(stale.find((r) => r.id === b.id)?.state).toBe("timed_out");
    expect(stale.find((r) => r.id === c.id)?.state).toBe("success");
    // La fila sigue "pending": un reporte tardío del equipo todavía aplica.
    expect((await repo.findByOtaId(a.otaId)).find((r) => r.id === a.id)?.state).toBe("pending");
  });
});
