// =========================================================================
// PINTU EV — Protocolo LAN Maestro <-> Cargadores (UDP), versión 2
//
// Fuente ÚNICA de verdad para ambos firmwares (env "master" y env "charger").
// Nunca redefinir estos structs en otro archivo: la v1 (MAESTROS31 /
// WALLESCLAVO1/2) duplicaba los structs a mano y por eso WALLESCLAVO1
// interpretaba el PWM como amperios.
//
// Trama (little-endian, packed):
//   Header (16 B) | payload (N B) | hmac (8 B)
//
//   magic(u16)='PE' | ver(u8)=2 | type(u8) | src_id(u8) | dst_id(u8)
//   | boot_ctr(u16) | seq(u32) | payload_len(u16) | reserved(u16)
//
// - src_id / dst_id: 0 = maestro, 1..MAX_CHARGERS = cargador, 0xFF = broadcast.
// - hmac = primeros 8 bytes de HMAC-SHA256(lan_key, header || payload),
//   mismo esquema que firmware/common/proto/auth.py (ESP-NOW).
// - Anti-replay: (boot_ctr, seq) debe ser estrictamente creciente por src_id.
//   boot_ctr se incrementa y persiste en NVS en cada arranque del emisor; seq
//   arranca en 0 en cada boot. Comparación lexicográfica (boot_ctr, seq).
// - lan_key: 32 bytes por sitio, en NVS (namespace "pintuev", key "lan_key").
//   Sin lan_key provisionada, el cargador NO entra en modo esclavo (queda en
//   estado seguro: relé abierto, CP +12V).
// =========================================================================
#pragma once

#include <stddef.h>
#include <stdint.h>

namespace pintuev {

constexpr uint16_t PROTO_MAGIC   = 0x4550;  // 'P','E' en little-endian
constexpr uint8_t  PROTO_VERSION = 2;
constexpr uint8_t  ID_MASTER     = 0;
constexpr uint8_t  ID_BROADCAST  = 0xFF;
constexpr uint8_t  MAX_CHARGERS  = 4;

constexpr uint16_t UDP_PORT_TO_MASTER  = 8888;  // telemetría / ota_status
constexpr uint16_t UDP_PORT_TO_CHARGER = 8889;  // comandos / ota

constexpr size_t HMAC_SIZE       = 8;
constexpr size_t LAN_KEY_SIZE    = 32;
constexpr size_t MAX_FRAME_SIZE  = 512;
constexpr size_t FW_VERSION_LEN  = 16;  // "1.2.3" + NUL, con relleno
constexpr size_t OTA_URL_LEN     = 256;

// Intervalos y timeouts (ms) — compartidos para que ambos lados coincidan.
constexpr uint32_t CMD_INTERVAL_MS          = 250;   // maestro -> cada cargador
constexpr uint32_t TELEMETRY_INTERVAL_MS    = 1000;  // cargador -> maestro
constexpr uint32_t CHARGER_WATCHDOG_MS      = 3000;  // sin CMD válido => corte seguro
constexpr uint32_t CHARGER_OFFLINE_MS       = 3500;  // maestro marca offline
constexpr uint32_t SESSION_RESUME_WINDOW_MS = 300000;// tras watchdog, misma session_id puede reanudar

enum class MsgType : uint8_t {
  CMD        = 0x01,  // maestro -> cargador (estado deseado, idempotente)
  TELEMETRY  = 0x02,  // cargador -> maestro
  OTA        = 0x03,  // maestro -> cargador
  OTA_STATUS = 0x04,  // cargador -> maestro
};

// Estado J1772 simplificado que reporta el cargador.
enum class EvseState : uint8_t {
  A_STANDBY   = 0,  // sin vehículo (+12V)
  B_CONNECTED = 1,  // vehículo conectado, sin pedir energía (+9V)
  C_CHARGING  = 2,  // vehículo pide energía, relé cerrado (+6V)
  FAULT       = 3,  // falla (sobrecorriente, CP inválido, etc.)
};

// Motivo de fin de sesión. Los strings MQTT correspondientes están en
// endReasonToString(); el servidor los guarda tal cual en ChargingSession.endReason.
enum class EndReason : uint8_t {
  NONE            = 0,
  USER_STOPPED    = 1,  // stop del servidor/usuario (authorize=false)
  UNPLUGGED       = 2,  // vehículo desconectado (volvió a estado A tras haber estado en B/C)
  QUOTA_REACHED   = 3,  // energía de sesión >= quota_wh
  OVERCURRENT     = 4,
  MASTER_LOST     = 5,  // watchdog: sin CMD válido y venció SESSION_RESUME_WINDOW_MS
  AUTH_TIMEOUT    = 6,  // autorizado pero el vehículo nunca se conectó (lo decide el maestro)
  FAULT           = 7,
};

#pragma pack(push, 1)

struct Header {
  uint16_t magic;
  uint8_t  ver;
  uint8_t  type;
  uint8_t  src_id;
  uint8_t  dst_id;
  uint16_t boot_ctr;
  uint32_t seq;
  uint16_t payload_len;
  uint16_t reserved;
};
static_assert(sizeof(Header) == 16, "Header debe medir 16 bytes");

// Maestro -> cargador. Es ESTADO DESEADO, no un evento: se reenvía cada
// CMD_INTERVAL_MS. session_id != 0 && authorize == 1 => hay autorización vigente.
// Un session_id nuevo (distinto al actual) => el cargador abre sesión nueva
// (energía de sesión a 0). Pausas C->B->C con el MISMO session_id NO reinician
// la energía (bug de la v1).
struct CmdPayload {
  uint8_t  authorize;        // 0/1
  uint8_t  reserved;
  // Límite en deciamperios (160 = 16.0 A). Rango efectivo 60..480.
  // PAUSA por reparto de carga: authorize=1 con max_current_da < 60 => el
  // cargador deja de ofrecer energía (CP sin PWM, +9V/+12V DC, relé abierto)
  // pero la sesión SIGUE abierta (misma energía acumulada, sin end_reason).
  // Al volver a >= 60 reanuda. No cuenta como fin de sesión ni como watchdog.
  uint16_t max_current_da;
  uint32_t session_id;       // asignado por el maestro, 0 = sin sesión
  uint32_t quota_wh;         // 0 = sin cuota; el cargador corta al alcanzarla
};

// Cargador -> maestro, cada TELEMETRY_INTERVAL_MS.
struct TelemetryPayload {
  uint8_t  state;            // EvseState
  uint8_t  flags;            // TelemetryFlags
  uint8_t  end_reason;       // EndReason de la ÚLTIMA sesión terminada (para last_session_id)
  uint8_t  mode;             // 0 = esclavo, 1 = wallbox autónomo (GPIO9 a GND)
  uint16_t pilot_mv;         // tensión CP medida (mV)
  uint16_t grid_dv;          // tensión de red (decivoltios)
  uint16_t current_ma;       // corriente medida (mA)
  uint16_t power_w;          // potencia activa (W)
  uint16_t pf_milli;         // factor de potencia * 1000
  uint16_t applied_current_da; // corriente que el cargador está ofreciendo por PWM (dA)
  uint32_t energy_total_wh;  // contador acumulado del equipo (persistido en NVS)
  uint32_t session_id;       // sesión en curso (0 si ninguna)
  uint32_t session_energy_wh;
  uint32_t session_seconds;  // segundos en estado C dentro de la sesión
  uint32_t last_session_id;  // última sesión terminada (para que el maestro publique "finished")
  uint32_t last_session_energy_wh;
  uint32_t uptime_s;
  char     fw_version[FW_VERSION_LEN];
};

enum TelemetryFlags : uint8_t {
  TF_PZEM_OK        = 1 << 0,
  TF_SESSION_ACTIVE = 1 << 1,  // hay session_id vigente (aunque esté en pausa C->B)
  TF_EV_CONNECTED   = 1 << 2,  // estado B o C
  TF_RELAY_CLOSED   = 1 << 3,
  TF_OVERCURRENT    = 1 << 4,
  TF_WATCHDOG       = 1 << 5,  // en corte por falta de maestro
  TF_ESTIMATED      = 1 << 6,  // mediciones estimadas (PZEM caído)
};

// Maestro -> cargador. El cargador descarga desde `url` (HTTPS) directamente
// del servidor y verifica sha256 antes de aceptar la imagen.
struct OtaPayload {
  uint32_t ota_id;           // identificador del despliegue (eco en OTA_STATUS)
  uint32_t size;             // bytes de la imagen
  uint8_t  sha256[32];
  char     version[FW_VERSION_LEN];
  char     url[OTA_URL_LEN];
};

enum class OtaState : uint8_t {
  IDLE          = 0,
  DOWNLOADING   = 1,
  SUCCESS       = 2,  // imagen verificada, reiniciando
  FAILED        = 3,
  REJECTED_BUSY = 4,  // hay sesión activa o vehículo conectado: no se actualiza
};

struct OtaStatusPayload {
  uint32_t ota_id;
  uint8_t  state;            // OtaState
  uint8_t  progress_pct;
  int16_t  error_code;       // 0 = ok; códigos de Update.getError() o propios negativos
  char     version[FW_VERSION_LEN];  // versión que está corriendo
};

#pragma pack(pop)

// ---------- API de framing (implementada en pintuev_proto.cpp) ----------

// Construye la trama completa en `out` (header + payload + hmac). Devuelve
// el largo total, o 0 si no cabe.
size_t encodeFrame(const uint8_t lanKey[LAN_KEY_SIZE], MsgType type, uint8_t srcId, uint8_t dstId,
                   uint16_t bootCtr, uint32_t seq, const void* payload, uint16_t payloadLen,
                   uint8_t* out, size_t outCap);

enum class DecodeResult : uint8_t { OK, TOO_SHORT, BAD_MAGIC, BAD_VERSION, BAD_LENGTH, BAD_HMAC };

// Valida magic/versión/largo/HMAC. En OK, `hdr` queda copiado y `payload`
// apunta dentro de `frame`. NO aplica anti-replay (ver ReplayGuard).
DecodeResult decodeFrame(const uint8_t lanKey[LAN_KEY_SIZE], const uint8_t* frame, size_t len,
                         Header& hdr, const uint8_t*& payload);

// Anti-replay por src_id: acepta solo (boot_ctr, seq) estrictamente mayor
// que el último aceptado de ese emisor.
class ReplayGuard {
 public:
  bool checkAndRecord(uint8_t srcId, uint16_t bootCtr, uint32_t seq);
  void reset(uint8_t srcId);

 private:
  struct Last { bool seen; uint16_t boot; uint32_t seq; };
  Last last_[256] = {};
};

// Utilidades
const char* endReasonToString(EndReason r);  // "user_stopped", "unplugged", ...
const char* evseStateToString(EvseState s);
bool parseHexKey(const char* hex, uint8_t out[LAN_KEY_SIZE]);  // 64 chars hex

}  // namespace pintuev
