import { MqttRouterService } from "./mqtt-router.service";
import { MqttConnectionService, MessageListener } from "./mqtt-connection.service";
import { ChargerTelemetryDetailService } from "./charger-telemetry-detail.service";
import { GridTelemetryService } from "./grid-telemetry.service";
import { AuthorizeChargeUseCase } from "../../application/use-cases/authorize-charge.use-case";
import { SettleChargingSessionUseCase } from "../../application/use-cases/settle-charging-session.use-case";
import { RecordTelemetryBatchUseCase } from "../../application/use-cases/record-telemetry-batch.use-case";
import { RecordCentralStatusUseCase } from "../../application/use-cases/record-central-status.use-case";
import { RecordOtaStatusUseCase } from "../../application/use-cases/record-ota-status.use-case";
import { RecordCentralInventoryUseCase } from "../../application/use-cases/record-central-inventory.use-case";

/** Conexión falsa: captura suscripciones y el listener, sin broker. */
class FakeConnection {
  subscriptions: Array<{ topic: string; qos: 0 | 1 }> = [];
  private listener: MessageListener | null = null;

  subscribe(topic: string, qos: 0 | 1 = 1) {
    this.subscriptions.push({ topic, qos });
  }

  onMessage(listener: MessageListener) {
    this.listener = listener;
  }

  emit(topic: string, payload: unknown) {
    this.listener!(topic, Buffer.from(typeof payload === "string" ? payload : JSON.stringify(payload)));
  }
}

function makeSut() {
  const connection = new FakeConnection();
  const recordCentralStatus = { execute: jest.fn().mockResolvedValue(undefined) };
  const settleSession = {
    execute: jest.fn().mockResolvedValue({ ok: true }),
    recordStarted: jest.fn().mockResolvedValue(undefined),
  };
  const recordTelemetry = { execute: jest.fn().mockResolvedValue(undefined) };
  const authorizeCharge = { execute: jest.fn().mockResolvedValue(undefined) };
  const recordOtaStatus = { execute: jest.fn().mockResolvedValue({ ok: true, updated: 1 }) };
  const recordInventory = { execute: jest.fn().mockResolvedValue(undefined) };
  const telemetryDetail = new ChargerTelemetryDetailService();
  const gridTelemetry = new GridTelemetryService();

  const router = new MqttRouterService(
    connection as unknown as MqttConnectionService,
    recordCentralStatus as unknown as RecordCentralStatusUseCase,
    settleSession as unknown as SettleChargingSessionUseCase,
    recordTelemetry as unknown as RecordTelemetryBatchUseCase,
    authorizeCharge as unknown as AuthorizeChargeUseCase,
    recordOtaStatus as unknown as RecordOtaStatusUseCase,
    recordInventory as unknown as RecordCentralInventoryUseCase,
    telemetryDetail,
    gridTelemetry,
  );
  router.onModuleInit();
  return { connection, recordCentralStatus, settleSession, recordOtaStatus, recordInventory, telemetryDetail, gridTelemetry };
}

/** dispatch es async detrás de un listener síncrono: dejar correr la microtask queue. */
const flush = () => new Promise((resolve) => setImmediate(resolve));

describe("MqttRouterService", () => {
  it("'started' con session_id liga la sesión; 'finished' pasa el session_id como string", async () => {
    const { connection, settleSession } = makeSut();

    connection.emit("sites/s1/central/sessions/events", { charger_id: 2, event: "started", session_id: 3000000001 });
    connection.emit("sites/s1/central/sessions/events", {
      charger_id: 2, event: "finished", session_id: 3000000001, total_energy_wh: 1200, reason: "unplugged",
    });
    await flush();

    expect(settleSession.recordStarted).toHaveBeenCalledWith({ mqttSiteId: "s1", chargerId: 2, centralSessionId: "3000000001" });
    expect(settleSession.execute).toHaveBeenCalledWith({
      mqttSiteId: "s1", chargerId: 2, totalEnergyWh: 1200, endReason: "unplugged", centralSessionId: "3000000001",
    });
  });

  it("subscribes to the new OTA/inventory/detail topics with the right QoS", () => {
    const { connection } = makeSut();

    expect(connection.subscriptions).toEqual(
      expect.arrayContaining([
        { topic: "sites/+/central/ota/status", qos: 1 },
        { topic: "sites/+/central/inventory", qos: 1 },
        { topic: "sites/+/central/telemetry/detail", qos: 0 },
        { topic: "sites/+/central/grid", qos: 0 },
      ]),
    );
  });

  it("passes fw_version from central/status to the use case", async () => {
    const { connection, recordCentralStatus } = makeSut();

    connection.emit("sites/s1/central/status", { state: "online", fw_version: "2.0.0", uptime_s: 5 });
    await flush();

    expect(recordCentralStatus.execute).toHaveBeenCalledWith("s1", "online", "2.0.0");
  });

  it("passes null fw_version when central/status has none (LWT)", async () => {
    const { connection, recordCentralStatus } = makeSut();

    connection.emit("sites/s1/central/status", { state: "offline" });
    await flush();

    expect(recordCentralStatus.execute).toHaveBeenCalledWith("s1", "offline", null);
  });

  it("settles only 'finished' session events", async () => {
    const { connection, settleSession } = makeSut();

    connection.emit("sites/s1/central/sessions/events", { charger_id: 2, event: "finished", total_energy_wh: 500, reason: "user_stopped" });
    await flush();

    expect(settleSession.execute).toHaveBeenCalledWith({ mqttSiteId: "s1", chargerId: 2, totalEnergyWh: 500, endReason: "user_stopped" });
  });

  it.each(["plugged", "unplugged", "started"])("ignores the '%s' session event without settling or throwing", async (event) => {
    const { connection, settleSession } = makeSut();

    expect(() => connection.emit("sites/s1/central/sessions/events", { charger_id: 2, event })).not.toThrow();
    await flush();

    expect(settleSession.execute).not.toHaveBeenCalled();
  });

  it("maps central/ota/status to RecordOtaStatusUseCase", async () => {
    const { connection, recordOtaStatus } = makeSut();

    connection.emit("sites/s1/central/ota/status", {
      ota_id: 42,
      target: "charger",
      charger_id: 2,
      state: "downloading",
      progress_pct: 40,
      error_code: 0,
      version: "2.0.0",
    });
    await flush();

    expect(recordOtaStatus.execute).toHaveBeenCalledWith("s1", {
      otaId: 42,
      chargerId: 2,
      state: "downloading",
      progressPct: 40,
      errorCode: 0,
      version: "2.0.0",
    });
  });

  it("maps a central OTA report with charger_id null", async () => {
    const { connection, recordOtaStatus } = makeSut();

    connection.emit("sites/s1/central/ota/status", { ota_id: 7, target: "central", charger_id: null, state: "success", progress_pct: 100, error_code: 0, version: "2.0.1" });
    await flush();

    expect(recordOtaStatus.execute).toHaveBeenCalledWith("s1", expect.objectContaining({ otaId: 7, chargerId: null, state: "success" }));
  });

  it("maps central/inventory to RecordCentralInventoryUseCase, dropping malformed charger entries", async () => {
    const { connection, recordInventory } = makeSut();

    connection.emit("sites/s1/central/inventory", {
      central_fw_version: "2.0.0",
      chargers: [
        { charger_id: 1, online: true, fw_version: "2.0.0", state: "standby", mode: "slave", ip: "192.168.1.20" },
        { online: true },
      ],
    });
    await flush();

    expect(recordInventory.execute).toHaveBeenCalledWith("s1", {
      centralFwVersion: "2.0.0",
      chargers: [{ chargerId: 1, online: true, fwVersion: "2.0.0", state: "standby", mode: "slave", ip: "192.168.1.20" }],
    });
  });

  it("stores central/telemetry/detail in memory", async () => {
    const { connection, telemetryDetail } = makeSut();

    connection.emit("sites/s1/central/telemetry/detail", { charger_id: 3, state: "charging", current_a: 15.5, power_w: 3500 });
    await flush();

    expect(telemetryDetail.getLatest("s1")).toEqual([expect.objectContaining({ chargerId: 3, currentA: 15.5, powerW: 3500 })]);
  });

  it("stores central/grid (acometida + DLM) in memory, per site", async () => {
    const { connection, gridTelemetry } = makeSut();

    connection.emit("sites/s1/central/grid", {
      mode: "monofasico_2l", lines: 2, fresh: true, total_w: 5200, total_va: 5600,
      l: [
        { n: 1, ok: true, v: 121.5, i: 24.1, w: 2700, pf: 0.93, hz: 60 },
        { n: 2, ok: true, v: 120.9, i: 22.0, w: 2500, pf: 0.94, hz: 60 },
      ],
      ev_ma: 16000, budget_ma: 20000, budget_source: "medidor_acometida", limited: true, capacity_ma: 50000,
    });
    await flush();

    const grid = gridTelemetry.getLatest("s1");
    expect(grid).toEqual(expect.objectContaining({
      mode: "monofasico_2l", fresh: true, totalW: 5200, evMa: 16000, budgetMa: 20000, limited: true, capacityMa: 50000,
    }));
    expect(grid?.lines).toEqual([
      { n: 1, ok: true, v: 121.5, i: 24.1, w: 2700, pf: 0.93, hz: 60 },
      { n: 2, ok: true, v: 120.9, i: 22.0, w: 2500, pf: 0.94, hz: 60 },
    ]);
    expect(gridTelemetry.getLatest("otro")).toBeNull();
  });

  it("survives a malformed JSON payload without throwing out of the listener", async () => {
    const { connection, recordOtaStatus } = makeSut();

    expect(() => connection.emit("sites/s1/central/ota/status", "{not json")).not.toThrow();
    await flush();

    expect(recordOtaStatus.execute).not.toHaveBeenCalled();
  });
});
