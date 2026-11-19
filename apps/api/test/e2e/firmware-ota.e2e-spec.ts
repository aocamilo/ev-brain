import { INestApplication } from "@nestjs/common";
import request from "supertest";
import { createHash } from "crypto";
import { bootstrapTestApp } from "../support/test-app";
import { FakeCentral } from "../support/fake-central";
import { testPrisma, truncateAll } from "../support/db";

const MQTT_SITE_ID = "e2e-ota-site";
const SITE_ID = "cccccccc-cccc-cccc-cccc-cccccccccccc";
const ADMIN_ID = "dddddddd-dddd-dddd-dddd-dddddddddddd";

function espImage(size = 4096): Buffer {
  const bytes = Buffer.alloc(size, 0x11);
  bytes[0] = 0xe9;
  return bytes;
}

async function eventually<T>(fn: () => Promise<T>, check: (value: T) => boolean, timeoutMs = 4000): Promise<T> {
  const start = Date.now();
  let last = await fn();
  while (!check(last) && Date.now() - start < timeoutMs) {
    await new Promise((r) => setTimeout(r, 100));
    last = await fn();
  }
  return last;
}

describe("Firmware OTA flow against a real broker and a real API instance", () => {
  let app: INestApplication;
  let central: FakeCentral;

  beforeAll(async () => {
    await truncateAll();
    await testPrisma.site.create({
      data: {
        id: SITE_ID,
        mqttSiteId: MQTT_SITE_ID,
        name: "Sitio OTA E2E",
        maxSiteCurrentMa: 120_000,
        siteCapacityMa: 140_000,
        safetyFactor: 0.9,
        staticFallbackCurrentMa: 60_000,
        pricePerKwhCents: 900,
      },
    });
    await testPrisma.user.create({
      data: { id: ADMIN_ID, siteId: SITE_ID, email: "ota-admin@example.com", name: "Admin OTA", role: "site_admin", balanceCents: 0 },
    });
    for (const chargerId of [1, 2]) {
      await testPrisma.charger.create({ data: { siteId: SITE_ID, chargerId, maxCurrentMa: 16_000 } });
    }

    app = await bootstrapTestApp();
    await app.listen(0);

    central = new FakeCentral(MQTT_SITE_ID);
    await central.connect();
    await central.subscribeToOtaCommands();
  });

  afterAll(async () => {
    await central.disconnect();
    await app.close();
    await truncateAll();
    await testPrisma.$disconnect();
  });

  it("uploads a release, sends the OTA command, serves the signed binary and records status + inventory", async () => {
    const server = app.getHttpServer();
    const image = espImage();

    const upload = await request(server)
      .post("/admin/firmware/releases")
      .set("x-user-id", ADMIN_ID)
      .field("target", "charger")
      .field("version", "2.0.1")
      .field("notes", "e2e")
      .attach("file", image, "fw.bin");
    expect(upload.status).toBe(201);
    expect(upload.body).toEqual(expect.objectContaining({ target: "charger", version: "2.0.1", sizeBytes: image.length }));
    expect(upload.body.sha256).toBe(createHash("sha256").update(image).digest("hex"));
    expect(upload.body).not.toHaveProperty("storagePath");

    const list = await request(server).get("/admin/firmware/releases").set("x-user-id", ADMIN_ID);
    expect(list.body.map((r: { id: string }) => r.id)).toEqual([upload.body.id]);

    const start = await request(server).post(`/admin/sites/${SITE_ID}/ota`).set("x-user-id", ADMIN_ID).send({ releaseId: upload.body.id });
    expect(start.status).toBe(202);
    expect(start.body.deployments).toHaveLength(2);

    const message = await central.waitForMessage("server/ota/command");
    const command = JSON.parse(message.payload.toString());
    expect(command).toEqual(
      expect.objectContaining({ ota_id: start.body.otaId, target: "charger", charger_id: 0, version: "2.0.1", sha256: upload.body.sha256, size: image.length }),
    );

    const url = new URL(command.url);
    const download = await request(server).get(`${url.pathname}${url.search}`).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => cb(null, Buffer.concat(chunks)));
    });
    expect(download.status).toBe(200);
    expect(download.headers["content-type"]).toBe("application/octet-stream");
    expect(download.headers["content-length"]).toBe(String(image.length));
    expect(Buffer.compare(download.body as Buffer, image)).toBe(0);

    const tampered = await request(server).get(`${url.pathname}?exp=${url.searchParams.get("exp")}&sig=${"0".repeat(64)}`);
    expect(tampered.status).toBe(403);

    await central.publishJson("central/ota/status", {
      ota_id: command.ota_id,
      target: "charger",
      charger_id: 2,
      state: "success",
      progress_pct: 100,
      error_code: 0,
      version: "2.0.1",
    });
    const deployments = await eventually(
      async () => (await request(server).get(`/admin/sites/${SITE_ID}/ota`).set("x-user-id", ADMIN_ID)).body,
      (rows: Array<{ chargerId: number; state: string }>) => rows.some((r) => r.chargerId === 2 && r.state === "success"),
    );
    const byCharger = Object.fromEntries(deployments.map((r: { chargerId: number; state: string }) => [r.chargerId, r.state]));
    expect(byCharger).toEqual({ 1: "pending", 2: "success" });

    await central.publishJson("central/inventory", {
      central_fw_version: "2.0.0",
      chargers: [{ charger_id: 2, online: true, fw_version: "2.0.1", state: "standby", mode: "slave", ip: "192.168.1.22" }],
    });
    await central.publishJson("central/telemetry/detail", { charger_id: 2, state: "standby", grid_v: 229.1, current_a: 0, power_w: 0, pf: 1 }, { qos: 0 });
    const devices = await eventually(
      async () => (await request(server).get(`/admin/sites/${SITE_ID}/devices`).set("x-user-id", ADMIN_ID)).body,
      (body: { central: { fwVersion: string | null }; chargers: Array<{ online: boolean; telemetry: unknown }> }) =>
        body.central.fwVersion === "2.0.0" && body.chargers[1]?.online === true && body.chargers[1]?.telemetry !== null,
    );
    expect(devices.central).toEqual(expect.objectContaining({ fwVersion: "2.0.0" }));
    expect(devices.chargers[0]).toEqual(expect.objectContaining({ chargerId: 1, online: false }));
    expect(devices.chargers[1]).toEqual(
      expect.objectContaining({ chargerId: 2, online: true, fwVersion: "2.0.1", lastState: "standby", mode: "slave", telemetry: expect.objectContaining({ gridV: 229.1 }) }),
    );
  });

  it("rejects a non-ESP32 image", async () => {
    const bad = Buffer.from("not a firmware image");
    const res = await request(app.getHttpServer())
      .post("/admin/firmware/releases")
      .set("x-user-id", ADMIN_ID)
      .field("target", "central")
      .field("version", "9.9.9")
      .attach("file", bad, "bad.bin");

    expect(res.status).toBe(400);
    expect(res.body.message).toBe("not_esp32_image");
  });

  it("forbids operating on another site", async () => {
    const res = await request(app.getHttpServer()).get(`/admin/sites/00000000-0000-0000-0000-000000000000/devices`).set("x-user-id", ADMIN_ID);

    expect(res.status).toBe(403);
  });
});
