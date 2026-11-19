#include "reports.h"

#include <Arduino.h>
#include <ArduinoJson.h>

#include "app_config.h"
#include "lan.h"
#include "sessions.h"
#include "uplink.h"
#include "util.h"

namespace master {

using namespace pintuev;

namespace {

uint32_t s_lastBatchMs = 0;
uint32_t s_lastInventoryMs = 0;
bool s_inventoryDirty = true;

void putU16(uint8_t* p, uint16_t v) {
  p[0] = v & 0xFF;
  p[1] = v >> 8;
}

// Formato (docs/20, telemetry-batch.codec.ts): count(u16) | N x [charger_id(u16)
// current_ma(u16) energy_wh_delta(u16)], little-endian, ordenado por charger_id.
void publishBatch() {
  uint8_t buf[2 + 6 * MAX_CHARGERS];
  uint16_t count = 0;
  for (uint8_t id = 1; id <= MAX_CHARGERS; id++) {
    if (!chargerOnline(id)) continue;
    ChargerInfo& c = g_chargers[id];
    const uint32_t total = c.tel.energy_total_wh;
    uint32_t delta = 0;
    if (!c.batchBaseValid) {
      c.batchBaseValid = true;  // primera lectura: solo fija la base
      c.batchBaseWh = total;
    } else {
      if (total < c.batchBaseWh) c.batchBaseWh = 0;  // contador reiniciado en el cargador
      delta = min<uint32_t>(total - c.batchBaseWh, 0xFFFF);
      // Avanza la base solo lo reportado: si hubo > 65535 Wh (no debería en 5 s)
      // el resto sale en lotes siguientes en vez de perderse.
      c.batchBaseWh += delta;
    }
    uint8_t* p = buf + 2 + 6 * count;
    putU16(p, id);
    putU16(p + 2, (uint16_t)min<uint32_t>(c.tel.current_ma, 0xFFFF));
    putU16(p + 4, (uint16_t)delta);
    count++;
  }
  if (count == 0) return;
  putU16(buf, count);
  uplinkPublishBin("central/telemetry/batch", buf, 2 + 6 * count, 0, false);
}

void publishDetail(uint8_t id) {
  const ChargerInfo& c = g_chargers[id];
  const TelemetryPayload& t = c.tel;
  JsonDocument doc;
  doc["charger_id"] = id;
  doc["state"] = evseStateToString(static_cast<EvseState>(t.state));
  doc["pilot_v"] = t.pilot_mv / 1000.0f;
  doc["grid_v"] = t.grid_dv / 10.0f;
  doc["current_a"] = t.current_ma / 1000.0f;
  doc["power_w"] = t.power_w;
  doc["pf"] = t.pf_milli / 1000.0f;
  doc["applied_current_a"] = t.applied_current_da / 10.0f;
  doc["energy_total_wh"] = t.energy_total_wh;
  doc["session_id"] = t.session_id;
  doc["session_energy_wh"] = t.session_energy_wh;
  doc["session_seconds"] = t.session_seconds;
  JsonObject f = doc["flags"].to<JsonObject>();
  f["pzem_ok"] = (t.flags & TF_PZEM_OK) != 0;
  f["ev_connected"] = (t.flags & TF_EV_CONNECTED) != 0;
  f["relay_closed"] = (t.flags & TF_RELAY_CLOSED) != 0;
  f["overcurrent"] = (t.flags & TF_OVERCURRENT) != 0;
  f["watchdog"] = (t.flags & TF_WATCHDOG) != 0;
  f["estimated"] = (t.flags & TF_ESTIMATED) != 0;
  doc["mode"] = t.mode == 1 ? "autonomous" : "slave";
  doc["fw_version"] = t.fw_version;
  char buf[640];
  size_t n = serializeJson(doc, buf, sizeof(buf));
  if (n > 0 && n < sizeof(buf)) uplinkPublish("central/telemetry/detail", buf, 0, false);
}

void publishInventory() {
  JsonDocument doc;
  doc["central_fw_version"] = FW_VERSION;
  JsonArray arr = doc["chargers"].to<JsonArray>();
  for (uint8_t id = 1; id <= MAX_CHARGERS; id++) {
    const ChargerInfo& c = g_chargers[id];
    if (!c.seen) continue;  // solo cargadores vistos desde el arranque
    JsonObject o = arr.add<JsonObject>();
    o["charger_id"] = id;
    o["online"] = chargerOnline(id);
    o["fw_version"] = c.tel.fw_version;
    o["state"] = evseStateToString(static_cast<EvseState>(c.tel.state));
    o["mode"] = c.tel.mode == 1 ? "autonomous" : "slave";
    o["ip"] = c.ip.toString();
  }
  char buf[768];
  size_t n = serializeJson(doc, buf, sizeof(buf));
  if (n > 0 && n < sizeof(buf)) uplinkPublish("central/inventory", buf, 1, true);
}

}  // namespace

void reportsRequestInventory() { s_inventoryDirty = true; }

void reportsLoop() {
  // Detecta transiciones online/offline para el inventario.
  static bool lastOnline[MAX_CHARGERS + 1] = {false};
  for (uint8_t id = 1; id <= MAX_CHARGERS; id++) {
    bool on = chargerOnline(id);
    if (on != lastOnline[id]) {
      lastOnline[id] = on;
      s_inventoryDirty = true;
    }
  }
  if (!uplinkConnected()) return;  // sin uplink no se avanza la base del delta

  if (since(s_lastBatchMs) >= TELEMETRY_BATCH_MS) {
    s_lastBatchMs = millis();
    publishBatch();
    for (uint8_t id = 1; id <= MAX_CHARGERS; id++) {
      if (chargerOnline(id)) publishDetail(id);
    }
  }
  if (since(s_lastInventoryMs) >= INVENTORY_PERIOD_MS ||
      (s_inventoryDirty && since(s_lastInventoryMs) >= INVENTORY_MIN_GAP_MS)) {
    s_lastInventoryMs = millis();
    s_inventoryDirty = false;
    publishInventory();
  }
}

}  // namespace master
