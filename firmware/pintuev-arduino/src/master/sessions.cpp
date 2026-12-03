#include "sessions.h"

#include <esp_random.h>

#include "app_config.h"
#include "grid.h"
#include "lan.h"
#include "reports.h"
#include "uplink.h"
#include "util.h"

namespace master {

using namespace pintuev;

Session g_sessions[MAX_CHARGERS + 1];

namespace {

uint32_t s_lastFinished[MAX_CHARGERS + 1];  // última session_id cerrada por cargador (dedupe de "finished")
uint32_t s_orderCtr = 0;

// Outbox persistente de "finished": se borra solo al recibir el PUBACK.
PendingFinished s_pending[PENDING_FIN_SLOTS];
uint16_t s_pendingPid[PENDING_FIN_SLOTS];   // packetId en vuelo (0 = no enviado)

HistoryEntry s_hist[HISTORY_LEN];
uint8_t s_histCount = 0, s_histHead = 0;

struct AutoReq {
  bool active;
  uint8_t attempts;
  uint32_t lastMs;
  uint32_t sinceMs;  // cuándo se conectó el EV (para el respaldo sin servidor del equipo individual)
};
AutoReq s_autoReq[MAX_CHARGERS + 1];

uint32_t s_lastRebalanceMs = 0;
bool s_forceRebalance = true;

// Presupuesto EV vigente (mA) y de dónde salió. Se recalcula SOLO en el ciclo
// de reparto (updateBudget), así la rampa de subida avanza a ritmo fijo y la
// web/CLI pueden leerlo sin efectos secundarios.
uint32_t s_budgetMa = DEFAULT_FALLBACK_MA;
uint32_t s_gridBudgetMa = 0;       // estado de la rampa con medidor
bool s_gridRampInit = false;       // la rampa tiene un valor previo válido
uint32_t s_lastBudgetMs = 0;
bool s_gridLimited = false;        // el medidor está recortando por debajo del tope administrativo
const char* s_budgetSource = "fallback_sin_config";
uint32_t s_lastEnergyPersistMs = 0;
bool s_energyDirty = false;

bool evConnected(const TelemetryPayload& t) {
  const EvseState st = static_cast<EvseState>(t.state);
  return (t.flags & TF_EV_CONNECTED) || st == EvseState::B_CONNECTED || st == EvseState::C_CHARGING;
}

void persist() {
  PersistedSession ps[MAX_CHARGERS];
  for (uint8_t i = 1; i <= MAX_CHARGERS; i++) {
    const Session& s = g_sessions[i];
    PersistedSession& p = ps[i - 1];
    memset(&p, 0, sizeof(p));
    p.id = s.id;
    p.maxCurrentMa = s.maxCurrentMa;
    p.quotaWh = s.quotaWh;
    p.order = s.order;
    p.lastEnergyWh = s.lastEnergyWh;
    p.phase = static_cast<uint8_t>(s.phase);
    p.started = s.started;
    p.evSeen = s.evSeen;
    p.origin = static_cast<uint8_t>(s.origin);
  }
  saveSessions(ps, &s_lastFinished[1], s_orderCtr);
  s_energyDirty = false;
  s_lastEnergyPersistMs = millis();
}

uint32_t newSessionId(uint8_t cid) {
  uint32_t id;
  do {
    id = esp_random();
  } while (id == 0 || id == s_lastFinished[cid] || id == g_sessions[cid].id);
  return id;
}

void publishEvent(uint8_t cid, const char* event) {
  if (!uplinkConnected()) return;
  char buf[128];
  const Session& s = g_sessions[cid];
  if (s.phase != SessionPhase::NONE && s.origin == SessionOrigin::SERVER) {
    snprintf(buf, sizeof(buf), "{\"charger_id\":%u,\"event\":\"%s\",\"session_id\":%lu}", cid, event,
             (unsigned long)s.id);
  } else {
    snprintf(buf, sizeof(buf), "{\"charger_id\":%u,\"event\":\"%s\"}", cid, event);
  }
  uplinkPublish("central/sessions/events", buf, 1, false);
}

void trySendPending() {
  if (!uplinkConnected()) return;
  for (uint8_t i = 0; i < PENDING_FIN_SLOTS; i++) {
    PendingFinished& p = s_pending[i];
    if (!p.valid) continue;
    // Ya en vuelo: dentro de una misma conexión QoS1 lo garantiza la librería.
    // Solo se reenvía tras reconectar (sessionsOnUplinkConnected borra los pid).
    // No reenviar por tiempo: un duplicado tardío podría liquidar una sesión
    // NUEVA del mismo charger_id (el servidor liquida por cargador).
    if (s_pendingPid[i] != 0) continue;
    char buf[192];
    snprintf(buf, sizeof(buf),
             "{\"charger_id\":%u,\"event\":\"finished\",\"session_id\":%lu,\"total_energy_wh\":%lu,"
             "\"reason\":\"%s\"}",
             p.chargerId, (unsigned long)p.sessionId, (unsigned long)p.energyWh, p.reason);
    uint16_t pid = uplinkPublish("central/sessions/events", buf, 1, false);
    if (pid != 0) {
      s_pendingPid[i] = pid;
      Serial.printf("[SES] finished enviado: cargador %u sesión %lu %lu Wh (%s)\n", p.chargerId,
                    (unsigned long)p.sessionId, (unsigned long)p.energyWh, p.reason);
    }
  }
}

void enqueueFinished(uint8_t cid, uint32_t sid, uint32_t energyWh, const char* reason) {
  int slot = -1;
  for (uint8_t i = 0; i < PENDING_FIN_SLOTS; i++) {
    if (!s_pending[i].valid) {
      slot = i;
      break;
    }
  }
  if (slot < 0) {
    // Outbox lleno (uplink caído mucho tiempo): se pisa el más viejo.
    Serial.println("[SES] AVISO: outbox de finished lleno, se descarta el más antiguo");
    slot = 0;
  }
  PendingFinished& p = s_pending[slot];
  p.valid = 1;
  p.chargerId = cid;
  p.sessionId = sid;
  p.energyWh = energyWh;
  strlcpy(p.reason, reason, sizeof(p.reason));
  s_pendingPid[slot] = 0;
  savePendingFinished(s_pending);
  trySendPending();
}

void historyPush(uint8_t cid, const Session& s, uint32_t energyWh, const char* reason) {
  HistoryEntry& h = s_hist[s_histHead];
  h.chargerId = cid;
  h.sessionId = s.id;
  h.energyWh = energyWh;
  h.seconds = s.lastSeconds;
  strlcpy(h.reason, reason, sizeof(h.reason));
  h.origin = s.origin;
  s_histHead = (s_histHead + 1) % HISTORY_LEN;
  if (s_histCount < HISTORY_LEN) s_histCount++;
}

// Cierra la sesión: exactamente un "finished" por sesión (dedupe por s_lastFinished).
void finishSession(uint8_t cid, uint32_t energyWh, const char* reason) {
  Session& s = g_sessions[cid];
  if (s.phase == SessionPhase::NONE) return;
  Serial.printf("[SES] Fin sesión %lu cargador %u: %lu Wh, %s\n", (unsigned long)s.id, cid,
                (unsigned long)energyWh, reason);
  historyPush(cid, s, energyWh, reason);
  s_lastFinished[cid] = s.id;
  const bool toServer = s.origin == SessionOrigin::SERVER;
  const uint32_t sid = s.id;
  memset(&s, 0, sizeof(s));
  persist();
  // Las sesiones locales (modo pruebas) no existen en el servidor: no se
  // publican, para no liquidar por error una sesión real del mismo charger_id.
  if (toServer) enqueueFinished(cid, sid, energyWh, reason);
  s_forceRebalance = true;
}

void createSession(uint8_t cid, SessionOrigin origin, uint32_t maxMa, uint32_t quotaWh) {
  Session& s = g_sessions[cid];
  memset(&s, 0, sizeof(s));
  s.phase = SessionPhase::ACTIVE;
  s.origin = origin;
  s.id = newSessionId(cid);
  s.maxCurrentMa = maxMa;
  s.quotaWh = quotaWh;
  s.order = ++s_orderCtr;
  s.createdMs = millis();
  persist();
  s_forceRebalance = true;
  Serial.printf("[SES] Nueva sesión %lu cargador %u (%s): %lu mA, cuota %lu Wh\n", (unsigned long)s.id, cid,
                origin == SessionOrigin::SERVER ? "servidor" : "local", (unsigned long)maxMa,
                (unsigned long)quotaWh);
}

void requestStop(uint8_t cid) {
  Session& s = g_sessions[cid];
  if (s.phase != SessionPhase::ACTIVE) return;
  s.phase = SessionPhase::STOPPING;
  s.stopMs = millis();
  persist();
  s_forceRebalance = true;
}

uint32_t requestedMa(const Session& s) { return min(s.maxCurrentMa, I_MAX_MA); }

// ---------------------------------------------------------------------
// Reparto de carga (docs/50): equal-share proporcional con mínimo de 6 A y
// admisión FIFO. Garantía: la suma de TODO lo ofrecido <= budget (se trunca,
// nunca se redondea hacia arriba).
// ---------------------------------------------------------------------
// docs/50: budget = min(tope_admin, capacidad_linea × factor − consumo_no_EV).
// Sin medir qué fase usa cada cargador, se asume lo peor: cada amperio EV
// extra cae en la línea MÁS cargada. Por eso:
//   presupuesto_fisico = corriente_EV_actual + min_k(capacidad × factor − I_k)
// (I_k ya incluye lo que hoy consumen los EV; esta forma no depende de que
// el carro haya aplicado todavía el último PWM ofrecido).
// Bajar es inmediato; subir, a GRID_RAMP_UP_MA_PER_S, para no oscilar.
void updateBudget() {
  const uint32_t now = millis();
  const uint32_t dtMs = s_lastBudgetMs ? (uint32_t)(now - s_lastBudgetMs) : 0;
  s_lastBudgetMs = now;

  if (!g_siteCfg.valid) {
    s_budgetMa = DEFAULT_FALLBACK_MA;
    s_budgetSource = "fallback_sin_config";
    s_gridLimited = false;
    return;
  }
  const uint32_t adminCap = (uint32_t)((float)g_siteCfg.maxSiteCurrentMa * g_siteCfg.safetyFactor);
  if (!gridEnabled() || g_siteCfg.siteCapacityMa == 0) {
    // Sin medidor (o sin capacidad informada): presupuesto fijo del servidor.
    s_budgetMa = adminCap;
    s_budgetSource = gridEnabled() ? "servidor_sin_capacidad" : "servidor";
    s_gridLimited = false;
    s_gridRampInit = false;
    return;
  }

  GridSnapshot g;
  gridSnapshot(g);
  if (!g.fresh) {
    // Medición caída o incompleta: NUNCA suponer que la red está libre.
    const uint32_t fb = g_siteCfg.staticFallbackMa ? g_siteCfg.staticFallbackMa : DEFAULT_FALLBACK_MA;
    s_budgetMa = min(adminCap, fb);
    s_budgetSource = "fallback_medidor_caido";
    s_gridLimited = true;
    s_gridBudgetMa = s_budgetMa;
    s_gridRampInit = true;  // al volver la medición, se sube en rampa desde el fallback
    return;
  }

  int64_t evMa = 0;
  for (uint8_t id = 1; id <= MAX_CHARGERS; id++) {
    if (chargerOnline(id)) evMa += g_chargers[id].tel.current_ma;
  }
  const int64_t lineLimitMa = (int64_t)((float)g_siteCfg.siteCapacityMa * g_siteCfg.safetyFactor);
  int64_t headroomMa = INT64_MAX;
  for (uint8_t k = 0; k < g.lines; k++) {
    headroomMa = min<int64_t>(headroomMa, lineLimitMa - (int64_t)(g.l[k].i * 1000.0f));
  }
  int64_t target = evMa + headroomMa;
  if (target < 0) target = 0;
  if (target > adminCap) target = adminCap;

  if (!s_gridRampInit || target <= s_gridBudgetMa) {
    s_gridBudgetMa = (uint32_t)target;
  } else {
    const uint64_t step = (uint64_t)GRID_RAMP_UP_MA_PER_S * dtMs / 1000;
    s_gridBudgetMa = (uint32_t)min<int64_t>(target, (int64_t)s_gridBudgetMa + (int64_t)max<uint64_t>(step, 1));
  }
  s_gridRampInit = true;
  s_budgetMa = s_gridBudgetMa;
  s_gridLimited = s_budgetMa < adminCap;
  s_budgetSource = "medidor_acometida";
}

void rebalance() {
  updateBudget();
  int64_t budget = s_budgetMa;
  // Cargadores en modo wallbox autónomo no obedecen al maestro: su consumo
  // medido se descuenta del presupuesto.
  for (uint8_t id = 1; id <= MAX_CHARGERS; id++) {
    if (chargerOnline(id) && g_chargers[id].tel.mode == 1) budget -= g_chargers[id].tel.current_ma;
  }
  if (budget < 0) budget = 0;

  uint32_t alloc[MAX_CHARGERS + 1] = {0};
  bool inSet[MAX_CHARGERS + 1] = {false};

  // Conjunto S: sesiones que consumen o quieren arrancar: en C, o en B sin
  // haber arrancado aún / pausadas por presupuesto. Un EV que pasó solo de C
  // a B (batería llena / pausa propia) queda fuera y solo recibe sobrante.
  uint8_t ids[MAX_CHARGERS];
  uint8_t n = 0;
  for (uint8_t id = 1; id <= MAX_CHARGERS; id++) {
    const Session& s = g_sessions[id];
    if (s.phase != SessionPhase::ACTIVE || !chargerOnline(id) || requestedMa(s) < I_MIN_MA) continue;
    if (g_chargers[id].tel.session_id != s.id) continue;  // aún no adoptó la sesión
    const EvseState st = static_cast<EvseState>(g_chargers[id].tel.state);
    if (st == EvseState::C_CHARGING || (st == EvseState::B_CONNECTED && (!s.started || s.pausedForBudget))) {
      ids[n++] = id;
      inSet[id] = true;
    }
  }
  // Orden de llegada (FIFO): inserción simple, n <= 4.
  for (uint8_t i = 1; i < n; i++) {
    for (uint8_t j = i; j > 0 && g_sessions[ids[j]].order < g_sessions[ids[j - 1]].order; j--) {
      uint8_t t = ids[j];
      ids[j] = ids[j - 1];
      ids[j - 1] = t;
    }
  }
  const uint8_t nMax = (uint8_t)min<int64_t>(budget / I_MIN_MA, MAX_CHARGERS);
  const uint8_t nAdm = min(n, nMax);
  int64_t sumReq = 0, sumHead = 0;
  for (uint8_t i = 0; i < nAdm; i++) {
    sumReq += requestedMa(g_sessions[ids[i]]);
    sumHead += requestedMa(g_sessions[ids[i]]) - I_MIN_MA;
  }
  if (sumReq <= budget) {
    for (uint8_t i = 0; i < nAdm; i++) alloc[ids[i]] = requestedMa(g_sessions[ids[i]]);
  } else {
    // 6 A garantizados a cada admitido + el resto proporcional al margen
    // (req - 6 A) de cada uno: equivale a escalar proporcionalmente con piso de 6 A.
    const int64_t extra = budget - (int64_t)I_MIN_MA * nAdm;
    for (uint8_t i = 0; i < nAdm; i++) {
      const int64_t head = requestedMa(g_sessions[ids[i]]) - I_MIN_MA;
      alloc[ids[i]] = I_MIN_MA + (uint32_t)(sumHead > 0 ? head * extra / sumHead : 0);
    }
  }
  int64_t leftover = budget;
  for (uint8_t i = 0; i < nAdm; i++) leftover -= alloc[ids[i]];
  for (uint8_t i = 0; i < n; i++) g_sessions[ids[i]].pausedForBudget = (i >= nAdm);

  // Resto de sesiones activas (EV aún no conectado, EV en B por decisión
  // propia): solo sobrante, en orden FIFO, para que la suma ofrecida nunca
  // supere el presupuesto aunque todos pasen a C a la vez.
  for (uint32_t pass = 0; pass < MAX_CHARGERS; pass++) {
    uint8_t best = 0;
    for (uint8_t id = 1; id <= MAX_CHARGERS; id++) {
      const Session& s = g_sessions[id];
      if (inSet[id] || s.phase != SessionPhase::ACTIVE) continue;
      if (best == 0 || s.order < g_sessions[best].order) best = id;
    }
    if (best == 0) break;
    inSet[best] = true;
    const uint32_t req = requestedMa(g_sessions[best]);
    if (chargerOnline(best) && req >= I_MIN_MA && leftover >= I_MIN_MA) {
      alloc[best] = (uint32_t)min<int64_t>(req, leftover);
      leftover -= alloc[best];
    }
  }

  for (uint8_t id = 1; id <= MAX_CHARGERS; id++) {
    Session& s = g_sessions[id];
    uint32_t da = (s.phase == SessionPhase::ACTIVE) ? alloc[id] / 100 : 0;  // mA -> dA truncando
    // max_current_da < 60 con authorize=1 = PAUSA (sesión abierta, sin energía).
    if (da < 60) da = 0;
    if (da > 480) da = 480;
    if (s.offeredDa != da && s.phase == SessionPhase::ACTIVE) {
      Serial.printf("[LB] Cargador %u: %.1f A (presupuesto %lld mA)\n", id, da / 10.0f, (long long)budget);
    }
    s.offeredDa = (uint16_t)da;
  }
}

void autoRequestLoop() {
  if (!g_settings.autoRequestOnPlug) return;
  for (uint8_t id = 1; id <= MAX_CHARGERS; id++) {
    AutoReq& a = s_autoReq[id];
    if (!a.active) continue;
    if (g_sessions[id].phase != SessionPhase::NONE) {
      a.active = false;
      continue;
    }
#ifdef PINTUEV_INDIVIDUAL
    // Equipo individual: sin servidor (sin internet o sin respuesta) la carga
    // NO se bloquea. Se abre una sesión local, que queda en la telemetría de
    // energía pero no se cobra. Un "no autorizado" explícito del servidor
    // desactiva el pedido (sessionsOnAuthResponse) y NUNCA llega acá.
    const bool noServer = !uplinkConnected() && since(a.sinceMs) >= OFFLINE_FALLBACK_MS;
    const bool noAnswer = a.attempts >= AUTO_REQ_MAX_ATTEMPTS && since(a.lastMs) >= AUTO_REQ_RETRY_MS;
    if (noServer || noAnswer) {
      a.active = false;
      Serial.printf("[SES] Sin %s: carga local en cargador %u (no se cobra)\n",
                    noServer ? "servidor" : "respuesta del servidor", id);
      createSession(id, SessionOrigin::LOCAL, I_MAX_MA, 0);
      continue;
    }
#endif
    if (!uplinkConnected() || since(a.lastMs) < AUTO_REQ_RETRY_MS) continue;
    if (a.attempts >= AUTO_REQ_MAX_ATTEMPTS) {
#ifdef PINTUEV_INDIVIDUAL
      continue;  // se espera AUTO_REQ_RETRY_MS desde el último intento y cae al respaldo local
#endif
      Serial.printf("[SES] auth/request cargador %u sin respuesta tras %u intentos\n", id, a.attempts);
      a.active = false;
      continue;
    }
    char ts[32], buf[128];
    if (isoNow(ts, sizeof(ts))) {
      snprintf(buf, sizeof(buf), "{\"charger_id\":%u,\"requested_at\":\"%s\"}", id, ts);
    } else {
      snprintf(buf, sizeof(buf), "{\"charger_id\":%u}", id);  // sin NTP aún: el servidor no usa la hora
    }
    if (uplinkPublish("server/auth/request", buf, 1, false)) {
      a.attempts++;
      a.lastMs = millis();
      Serial.printf("[SES] auth/request cargador %u (intento %u)\n", id, a.attempts);
    }
  }
}

}  // namespace

// ---------------------------------------------------------------------

void sessionsBegin() {
  memset(g_sessions, 0, sizeof(g_sessions));
  memset(s_autoReq, 0, sizeof(s_autoReq));
  PersistedSession ps[MAX_CHARGERS];
  loadSessions(ps, &s_lastFinished[1], s_orderCtr);
  for (uint8_t i = 1; i <= MAX_CHARGERS; i++) {
    const PersistedSession& p = ps[i - 1];
    if (p.phase == 0 || p.id == 0) continue;
    Session& s = g_sessions[i];
    s.phase = static_cast<SessionPhase>(p.phase);
    s.origin = static_cast<SessionOrigin>(p.origin);
    s.id = p.id;
    s.maxCurrentMa = p.maxCurrentMa;
    s.quotaWh = p.quotaWh;
    s.order = p.order;
    s.lastEnergyWh = p.lastEnergyWh;
    s.started = p.started;
    s.evSeen = p.evSeen;
    s.createdMs = millis();
    s.stopMs = millis();
    Serial.printf("[SES] Restaurada sesión %lu cargador %u (%s)\n", (unsigned long)s.id, i,
                  s.phase == SessionPhase::STOPPING ? "deteniendo" : "activa");
  }
  loadPendingFinished(s_pending);
  memset(s_pendingPid, 0, sizeof(s_pendingPid));
}

void sessionsLoop() {
  const uint32_t now = millis();
  for (uint8_t id = 1; id <= MAX_CHARGERS; id++) {
    Session& s = g_sessions[id];
    if (s.phase == SessionPhase::NONE) continue;
    const ChargerInfo& c = g_chargers[id];
    // Tiempo sin contacto: desde la última telemetría o desde la creación/restauración.
    uint32_t silentFor = since(s.createdMs);
    if (c.seen) silentFor = min(silentFor, since(c.lastSeenMs));

    if (s.phase == SessionPhase::STOPPING && since(s.stopMs) > STOP_ACK_TIMEOUT_MS) {
      finishSession(id, s.lastEnergyWh, "user_stopped");
    } else if (s.phase == SessionPhase::ACTIVE && !s.evSeen && since(s.createdMs) > AUTH_TIMEOUT_MS) {
      finishSession(id, 0, "auth_timeout");
    } else if (silentFor > SESSION_RESUME_WINDOW_MS) {
      finishSession(id, s.lastEnergyWh, "charger_offline");
    }
  }

  if (s_forceRebalance || since(s_lastRebalanceMs) >= REBALANCE_INTERVAL_MS) {
    s_forceRebalance = false;
    s_lastRebalanceMs = now;
    rebalance();
  }
  autoRequestLoop();
  trySendPending();
  if (s_energyDirty && since(s_lastEnergyPersistMs) >= ENERGY_PERSIST_MS) persist();
}

void sessionsOnTelemetry(uint8_t id, const TelemetryPayload* prev, const TelemetryPayload& now) {
  const bool evNow = evConnected(now);
  if (prev) {
    const bool evPrev = evConnected(*prev);
    if (!evPrev && evNow) {
      publishEvent(id, "plugged");
      if (g_settings.autoRequestOnPlug && g_sessions[id].phase == SessionPhase::NONE) {
        // Una vez por enchufada; el primer intento sale en el siguiente loop.
        s_autoReq[id] = AutoReq{true, 0, millis() - AUTO_REQ_RETRY_MS, millis()};
      }
    } else if (evPrev && !evNow) {
      publishEvent(id, "unplugged");
      s_autoReq[id].active = false;
    }
    if (prev->state != now.state || prev->mode != now.mode) reportsRequestInventory();
  } else {
    reportsRequestInventory();
  }

  Session& s = g_sessions[id];
  if (s.phase == SessionPhase::NONE) return;

  // El cargador cerró NUESTRA sesión (unplugged, quota, overcurrent, stop...).
  if (now.last_session_id == s.id) {
    s.lastSeconds = max(s.lastSeconds, now.session_seconds);
    finishSession(id, now.last_session_energy_wh, endReasonToString(static_cast<EndReason>(now.end_reason)));
    return;
  }
  if (now.session_id != s.id) return;  // aún no recibió el CMD con esta sesión

  if (now.session_energy_wh != s.lastEnergyWh) {
    s.lastEnergyWh = now.session_energy_wh;
    s_energyDirty = true;
  }
  s.lastSeconds = now.session_seconds;
  if (evNow && !s.evSeen) {
    s.evSeen = true;
    persist();
  }
  if (static_cast<EvseState>(now.state) == EvseState::C_CHARGING && !s.started &&
      s.phase == SessionPhase::ACTIVE) {
    s.started = true;
    s.startedMs = millis();
    persist();
    publishEvent(id, "started");
  }
}

void sessionsBuildCmd(uint8_t id, CmdPayload& out) {
  memset(&out, 0, sizeof(out));
  const Session& s = g_sessions[id];
  if (s.phase == SessionPhase::ACTIVE) {
    out.authorize = 1;
    out.max_current_da = s.offeredDa;
    out.session_id = s.id;
    out.quota_wh = s.quotaWh;
  } else if (s.phase == SessionPhase::STOPPING) {
    // authorize=0 con la MISMA session_id: el cargador la cierra con USER_STOPPED
    // y la reporta en last_session_id.
    out.authorize = 0;
    out.session_id = s.id;
    out.quota_wh = s.quotaWh;
  }
}

void sessionsOnSiteConfig(JsonDocument& doc) {
  SiteConfig c = g_siteCfg;
  c.maxSiteCurrentMa = doc["max_site_current_ma"] | c.maxSiteCurrentMa;
  c.safetyFactor = doc["safety_factor"] | (c.valid ? c.safetyFactor : DEFAULT_SAFETY_FACTOR);
  c.staticFallbackMa = doc["static_fallback_current_ma"] | c.staticFallbackMa;
  c.tariffPerKwh = doc["tariff_per_kwh"] | c.tariffPerKwh;
  c.siteCapacityMa = doc["site_capacity_ma"] | c.siteCapacityMa;
  if (c.maxSiteCurrentMa == 0 || !(c.safetyFactor > 0.0f && c.safetyFactor <= 1.0f)) {
    Serial.println("[CFG] central/config inválida, se ignora");
    return;
  }
  c.valid = 1;
  // Llega en cada reconexión (retained): solo se escribe NVS si cambió.
  if (memcmp(&c, &g_siteCfg, sizeof(c)) != 0) {
    g_siteCfg = c;
    saveSiteConfig();
    Serial.printf("[CFG] Sitio: max %lu mA x %.2f, acometida %lu mA/linea, fallback %lu mA, tarifa %lu\n",
                  (unsigned long)c.maxSiteCurrentMa, c.safetyFactor, (unsigned long)c.siteCapacityMa,
                  (unsigned long)c.staticFallbackMa, (unsigned long)c.tariffPerKwh);
  }
  s_forceRebalance = true;
}

void sessionsOnAuthResponse(JsonDocument& doc) {
  const int id = doc["charger_id"] | -1;
  if (!validChargerId(id)) {
    Serial.printf("[SES] auth/response para charger_id %d fuera de rango 1..%u, se ignora\n", id, MAX_CHARGERS);
    return;
  }
  s_autoReq[id].active = false;
  if (!(doc["authorized"] | false)) {
    Serial.printf("[SES] Cargador %d NO autorizado: %s\n", id, (const char*)(doc["reason"] | "?"));
    return;
  }
  const uint32_t maxMa = doc["max_current_ma"] | 16000;
  const uint32_t quotaWh = doc["quota_wh"] | 0;
  Session& s = g_sessions[id];
  if (s.phase == SessionPhase::ACTIVE && s.origin == SessionOrigin::SERVER) {
    // Renovación: misma sesión, nuevos límites (docs/50: el servidor puede extender la cuota).
    s.maxCurrentMa = maxMa;
    s.quotaWh = quotaWh;
    persist();
    s_forceRebalance = true;
    Serial.printf("[SES] Renovada sesión %lu cargador %d: %lu mA, cuota %lu Wh\n", (unsigned long)s.id, id,
                  (unsigned long)maxMa, (unsigned long)quotaWh);
    return;
  }
  if (s.phase != SessionPhase::NONE) {
    Serial.printf("[SES] Cargador %d ocupado (sesión %s en curso), auth/response ignorada\n", id,
                  s.origin == SessionOrigin::LOCAL ? "local" : "deteniéndose");
    return;
  }
  createSession((uint8_t)id, SessionOrigin::SERVER, maxMa, quotaWh);
}

void sessionsOnServerStop(JsonDocument& doc) {
  const int id = doc["charger_id"] | -1;
  if (!validChargerId(id)) return;
  Session& s = g_sessions[id];
  Serial.printf("[SES] Stop del servidor cargador %d (%s)\n", id, (const char*)(doc["reason"] | "?"));
  if (s.phase == SessionPhase::ACTIVE) {
    requestStop((uint8_t)id);
    return;
  }
  if (s.phase == SessionPhase::NONE) {
    // El servidor cree que hay sesión y nosotros no (p. ej. NVS perdida). Si
    // no hay un finished pendiente para ese cargador, cerramos la suya con 0 Wh
    // (no medimos nada); el settle del servidor es idempotente.
    for (uint8_t i = 0; i < PENDING_FIN_SLOTS; i++) {
      if (s_pending[i].valid && s_pending[i].chargerId == id) return;
    }
    enqueueFinished((uint8_t)id, 0, 0, "no_session");
  }
}

void sessionsOnUplinkConnected() {
  memset(s_pendingPid, 0, sizeof(s_pendingPid));  // los packetId viejos ya no valen
  trySendPending();
}

void sessionsOnPublishAck(uint16_t packetId) {
  for (uint8_t i = 0; i < PENDING_FIN_SLOTS; i++) {
    if (s_pending[i].valid && s_pendingPid[i] == packetId) {
      s_pending[i].valid = 0;
      s_pendingPid[i] = 0;
      savePendingFinished(s_pending);
      return;
    }
  }
}

bool sessionsLocalAllowed() { return !uplinkConfigured() || g_settings.localMode; }

bool sessionsLocalStart(uint8_t id, float amps, String& err) {
  if (!validChargerId(id)) return err = "cargador inválido", false;
  if (!sessionsLocalAllowed()) return err = "inicio local deshabilitado: hay servidor configurado (active modo local/pruebas)", false;
  if (g_sessions[id].phase != SessionPhase::NONE) return err = "el cargador ya tiene una sesión", false;
  if (!(amps >= 6.0f && amps <= 48.0f)) return err = "amperaje fuera de 6..48 A", false;
  createSession(id, SessionOrigin::LOCAL, (uint32_t)(amps * 1000.0f), 0);
  return true;
}

bool sessionsLocalStop(uint8_t id, String& err) {
  if (!validChargerId(id)) return err = "cargador inválido", false;
  if (g_sessions[id].phase != SessionPhase::ACTIVE) return err = "no hay sesión activa", false;
  // Detener desde la web siempre está permitido (seguridad > política).
  requestStop(id);
  return true;
}

uint32_t sessionsBudgetMa() { return s_budgetMa; }
const char* sessionsBudgetSource() { return s_budgetSource; }
bool sessionsGridLimited() { return s_gridLimited; }

bool sessionsStartedWithin(uint32_t windowMs) {
  for (uint8_t id = 1; id <= MAX_CHARGERS; id++) {
    const Session& s = g_sessions[id];
    if (s.phase == SessionPhase::NONE) continue;
    // Recién autorizada (o restaurada tras reinicio) o recién pasada a C: el
    // EV está negociando; un reinicio del maestro ahora es lo más molesto.
    if (since(s.createdMs) < windowMs) return true;
    if (s.startedMs != 0 && since(s.startedMs) < windowMs) return true;
  }
  return false;
}

uint8_t sessionsActiveCount() {
  uint8_t n = 0;
  for (uint8_t id = 1; id <= MAX_CHARGERS; id++) n += g_sessions[id].phase != SessionPhase::NONE;
  return n;
}

uint8_t sessionsHistoryCount() { return s_histCount; }

const HistoryEntry& sessionsHistoryAt(uint8_t i) {
  return s_hist[(s_histHead + HISTORY_LEN - 1 - i) % HISTORY_LEN];
}

uint8_t sessionsPendingFinishedCount() {
  uint8_t n = 0;
  for (uint8_t i = 0; i < PENDING_FIN_SLOTS; i++) n += s_pending[i].valid;
  return n;
}

}  // namespace master
