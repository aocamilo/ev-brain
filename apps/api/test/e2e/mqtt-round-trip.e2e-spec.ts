import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { bootstrapTestApp } from "../support/test-app";
import { FakeCentral } from "../support/fake-central";
import { testPrisma, truncateAll } from "../support/db";

const MQTT_SITE_ID = "e2e-test-site";
const SITE_ID = "44444444-4444-4444-4444-444444444444";
const USER_ID = "55555555-5555-5555-5555-555555555555";
const CHARGER_REF_ID = "66666666-6666-6666-6666-666666666666";

describe("MQTT round-trip against a real broker and a real API instance", () => {
  let app: INestApplication;
  let central: FakeCentral;

  beforeAll(async () => {
    await truncateAll();
    await testPrisma.site.create({
      data: {
        id: SITE_ID,
        mqttSiteId: MQTT_SITE_ID,
        name: "Sitio E2E",
        maxSiteCurrentMa: 120_000,
        siteCapacityMa: 140_000,
        safetyFactor: 0.9,
        staticFallbackCurrentMa: 60_000,
        pricePerKwhCents: 900,
      },
    });
    await testPrisma.user.create({
      data: { id: USER_ID, siteId: SITE_ID, email: "e2e@example.com", name: "E2E Test", balanceCents: 50_000 },
    });
    await testPrisma.charger.create({
      data: {
        id: CHARGER_REF_ID,
        siteId: SITE_ID,
        chargerId: 2,
        userId: USER_ID,
        maxCurrentMa: 16_000,
        status: "enabled",
      },
    });

    app = await bootstrapTestApp();
    await app.listen(0); // puerto efímero, no pisa el :3000 de desarrollo

    // client_id propio, nunca el mqttSiteId (hallazgo #9) -- si usara
    // "e2e-test-site" y algo más se conectara con ese mismo id, el broker
    // expulsaría a uno de los dos.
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

  it("marks the site online and republishes the retained config on status:online", async () => {
    // El primer mensaje que capture waitForMessage("central/config") puede
    // ser el retenido del arranque de la app (SiteConfigPublisherService
    // publica al bootear, y ese retained se entrega apenas nos suscribimos,
    // antes incluso de publicar status:online) -- no sirve como señal de
    // que ESTE evento en particular ya se procesó. Sondear la base
    // directamente es la señal confiable acá.
    await central.publishStatus("online");

    const site = await pollUntil(
      () => testPrisma.site.findUnique({ where: { id: SITE_ID } }),
      (s) => s?.centralStatus === "online",
    );
    expect(site?.centralStatus).toBe("online");

    const configMsg = await central.waitForMessage("central/config");
    expect(JSON.parse(configMsg.payload.toString())).toEqual({
      max_site_current_ma: 120_000,
      safety_factor: 0.9, // number, no string -- hallazgo #10
      static_fallback_current_ma: 60_000,
      tariff_per_kwh: 900,
      site_capacity_ma: 140000,
    });
  });

  it("authorizes a real auth/request from the central with the seeded balance", async () => {
    await central.publishAuthRequest(2);

    const responseMsg = await central.waitForMessage("server/auth/response");
    expect(JSON.parse(responseMsg.payload.toString())).toEqual({
      charger_id: 2,
      authorized: true,
      max_current_ma: 16_000,
      quota_wh: 55_555,
    });

    const session = await testPrisma.chargingSession.findUnique({ where: { openKey: `${SITE_ID}:2` } });
    expect(session).not.toBeNull();
  });

  it("persists a real binary telemetry/batch", async () => {
    await central.publishTelemetryBatch([[2, 16_000, 22]]);

    await new Promise((resolve) => setTimeout(resolve, 300)); // QoS 0, sin ACK que esperar

    const samples = await testPrisma.telemetrySample.findMany({ where: { siteId: SITE_ID, chargerId: 2 } });
    expect(samples).toHaveLength(1);
    expect(samples[0].currentMa).toBe(16_000);
    expect(samples[0].energyWhDelta).toBe(22);
  });

  it("settles the session on sessions/events, debiting the real balance", async () => {
    await central.publishSessionFinished(2, 5_000);
    await new Promise((resolve) => setTimeout(resolve, 300));

    const user = await testPrisma.user.findUnique({ where: { id: USER_ID } });
    expect(user?.balanceCents).toBe(45_500);

    const session = await testPrisma.chargingSession.findFirst({ where: { chargerId: 2, siteId: SITE_ID } });
    expect(session?.openKey).toBeNull();
    expect(session?.costCents).toBe(4_500);
  });

  it("re-delivering the same sessions/events event does not charge twice", async () => {
    await central.publishSessionFinished(2, 5_000); // reentrega QoS 1
    await new Promise((resolve) => setTimeout(resolve, 300));

    const user = await testPrisma.user.findUnique({ where: { id: USER_ID } });
    expect(user?.balanceCents).toBe(45_500); // sin cambios

    const wallet = await testPrisma.walletTransaction.findMany({ where: { userId: USER_ID } });
    expect(wallet).toHaveLength(1);
  });

  it("POST /me/charger/start triggers an unsolicited auth/response, exactly like the docs describe", async () => {
    // El saldo ya viene debitado por la liquidación de un test anterior en
    // este mismo recorrido secuencial (50_000 -> 45_500 tras pagar 4_500) --
    // la cuota esperada acá refleja ese saldo actual, no el saldo inicial.
    const server = app.getHttpServer();
    const res = await request(server)
      .post("/me/charger/start")
      .set("x-user-id", USER_ID)
      .expect(202);

    expect(res.body).toEqual({ authorized: true, maxCurrentMa: 16_000, quotaWh: 50_555 });

    const session = await testPrisma.chargingSession.findUnique({ where: { openKey: `${SITE_ID}:2` } });
    expect(session).not.toBeNull();
  });
});

async function pollUntil<T>(read: () => Promise<T>, predicate: (value: T) => boolean, timeoutMs = 4000): Promise<T> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const value = await read();
    if (predicate(value)) return value;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error("timeout esperando la condición");
}
