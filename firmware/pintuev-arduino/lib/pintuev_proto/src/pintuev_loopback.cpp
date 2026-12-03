#include "pintuev_loopback.h"

// Solo el env "individual" la usa: en master/charger no se reservan las colas (8 KB de RAM).
#ifdef PINTUEV_INDIVIDUAL

#include <Arduino.h>
#include <string.h>

#include "pintuev_proto.h"

namespace pintuev {
namespace loopback {

namespace {

// 8 tramas por sentido: el maestro manda 1 CMD cada 250 ms (+ OTA rara) y el
// cargador 1 telemetría por segundo; ambos lados drenan en cada vuelta del loop.
constexpr size_t DEPTH = 8;

struct Queue {
  uint8_t data[DEPTH][MAX_FRAME_SIZE];
  uint16_t len[DEPTH];
  uint8_t head = 0, count = 0;
};

Queue s_q[2];
// El OTA del cargador reporta estado desde otra tarea: se protege con spinlock.
portMUX_TYPE s_mux = portMUX_INITIALIZER_UNLOCKED;

}  // namespace

bool push(Dir dir, const uint8_t* frame, size_t len) {
  if (len == 0 || len > MAX_FRAME_SIZE) return false;
  Queue& q = s_q[static_cast<uint8_t>(dir)];
  bool ok = false;
  portENTER_CRITICAL(&s_mux);
  if (q.count < DEPTH) {
    const uint8_t slot = (q.head + q.count) % DEPTH;
    memcpy(q.data[slot], frame, len);
    q.len[slot] = static_cast<uint16_t>(len);
    q.count++;
    ok = true;
  }
  portEXIT_CRITICAL(&s_mux);
  return ok;
}

size_t pop(Dir dir, uint8_t* out, size_t cap) {
  Queue& q = s_q[static_cast<uint8_t>(dir)];
  size_t n = 0;
  portENTER_CRITICAL(&s_mux);
  if (q.count > 0) {
    n = q.len[q.head];
    if (n <= cap) memcpy(out, q.data[q.head], n);
    else n = 0;  // no cabe: se descarta
    q.head = (q.head + 1) % DEPTH;
    q.count--;
  }
  portEXIT_CRITICAL(&s_mux);
  return n;
}

}  // namespace loopback
}  // namespace pintuev

#endif  // PINTUEV_INDIVIDUAL
