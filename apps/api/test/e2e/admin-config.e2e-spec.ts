import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { bootstrapTestApp } from "../support/test-app";
import { FakeCentral } from "../support/fake-central";
import { testPrisma, truncateAll } from "../support/db";

const MQTT_SITE_ID = "e2e-admin-site";
const SITE_ID = "88888888-8888-8888-8888-888888888888";
const ADMIN_ID = "99999999-9999-9999-9999-999999999999";
const RESIDENT_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const CHARGER_REF_ID = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";

describe("Admin config/chargers against a real broker and a real API instance", () => {
  let app: INestApplication;
  let central: FakeCentral;

  beforeAll(async () => {
    await truncateAll();
    await testPrisma.site.create({
      data: {
        id: SITE_ID,
        mqttSiteId: MQTT_SITE_ID,
        name: "Sitio Admin E2E",
        maxSiteCurrentMa: 120_000,
        siteCapacityMa: 140_000,
        safetyFactor: 0.9,
        staticFallbackCurrentMa: 60_000,
        pricePerKwhCents: 900,
      },
    });
    await testPrisma.user.create({
      data: { id: ADMIN_ID, siteId: SITE_ID, email: "admin@example.com", name: "Admin E2E", role: "site_admin", balanceCents: 0 },
    });
    await testPrisma.user.create({
      data: { id: RESIDENT_ID, siteId: SITE_ID, email: "resident@example.com", name: "Resident E2E", balanceCents: 50_000 },
    });
    await testPrisma.charger.create({
      data: { id: CHARGER_REF_ID, siteId: SITE_ID, chargerId: 2, userId: RESIDENT_ID, maxCurrentMa: 16_000, status: "enabled" },
    });

    app = await bootstrapTestApp();
    await app.listen(0);

    central = new FakeCentral(MQTT_SITE_ID);
    await central.connect();
    await central.subscribeToServerTopics();
  });

  afterAll(async () => {
    await central.disconnect();
    await app.close();
    await truncateAll();
    await testPrisma.$disconnect();
  });

  it("PATCH /admin/site as admin persists the patch and republishes retained central/config with numbers, not strings", async () => {
    const server = app.getHttpServer();
    // El primer mensaje en central/config es el retenido del arranque (con
    // los valores originales del seed) -- hay que esperar uno NUEVO después
    // del PATCH, no el primero que matchee el topic.
    const baseline = central.messagesOn("central/config").length;

    await request(server)
      .patch("/admin/site")
      .set("x-user-id", ADMIN_ID)
      .send({ maxSiteCurrentMa: 100_000, safetyFactor: 0.8, staticFallbackCurrentMa: 50_000, pricePerKwhCents: 950 })
      .expect(200);

    const configMsg = await waitForNextMessage(central, "central/config", baseline);
    expect(JSON.parse(configMsg.payload.toString())).toEqual({
      max_site_current_ma: 100_000,
      safety_factor: 0.8, // number, no string -- hallazgo #10, revalidado en esta segunda puerta
      static_fallback_current_ma: 50_000,
      tariff_per_kwh: 950,
      site_capacity_ma: 140000,
    });

    const site = await testPrisma.site.findUnique({ where: { id: SITE_ID } });
    expect(site?.maxSiteCurrentMa).toBe(100_000);
  });

  it("PATCH /admin/site as a resident is rejected with 403 and publishes nothing new", async () => {
    const server = app.getHttpServer();
    const before = central.messagesOn("central/config").length;

    await request(server)
      .patch("/admin/site")
      .set("x-user-id", RESIDENT_ID)
      .send({ maxSiteCurrentMa: 10_000, safetyFactor: 0.5, staticFallbackCurrentMa: 5_000, pricePerKwhCents: 100 })
      .expect(403);

    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(central.messagesOn("central/config").length).toBe(before);
    const site = await testPrisma.site.findUnique({ where: { id: SITE_ID } });
    expect(site?.maxSiteCurrentMa).toBe(100_000); // sin cambios, sigue el valor del test anterior
  });

  it("PATCH /admin/site with an invalid config is rejected with 400 and nothing is persisted or published", async () => {
    const server = app.getHttpServer();
    const before = central.messagesOn("central/config").length;

    await request(server)
      .patch("/admin/site")
      .set("x-user-id", ADMIN_ID)
      .send({ maxSiteCurrentMa: 999_999, safetyFactor: 0.8, staticFallbackCurrentMa: 50_000, pricePerKwhCents: 950 })
      .expect(400);

    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(central.messagesOn("central/config").length).toBe(before);
    const site = await testPrisma.site.findUnique({ where: { id: SITE_ID } });
    expect(site?.maxSiteCurrentMa).toBe(100_000); // sin cambios
  });

  it("POST /admin/chargers/2/stop publishes a real commands/stop", async () => {
    const server = app.getHttpServer();

    await request(server).post("/admin/chargers/2/stop").set("x-user-id", ADMIN_ID).expect(202);

    const stopMsg = await central.waitForMessage("commands/stop");
    expect(JSON.parse(stopMsg.payload.toString())).toEqual({ charger_id: 2, reason: "admin_stopped" });
  });
});

async function waitForNextMessage(
  central: FakeCentral,
  topicSuffix: string,
  baselineCount: number,
  timeoutMs = 4000,
): Promise<{ topic: string; payload: Buffer }> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const msgs = central.messagesOn(topicSuffix);
    if (msgs.length > baselineCount) return msgs[msgs.length - 1];
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`timeout esperando un mensaje nuevo en .../${topicSuffix}`);
}
