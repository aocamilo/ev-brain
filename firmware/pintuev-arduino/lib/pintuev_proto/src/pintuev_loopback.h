// =========================================================================
// Transporte en memoria para el firmware "individual" (maestro + cargador en
// el MISMO chip, env "individual"). Reemplaza al UDP de la LAN: las tramas
// siguen siendo pintuev_proto v2 completas (HMAC + anti-replay), solo cambia
// el medio. Dos colas acotadas, una por sentido.
//
// Se usa únicamente con -DPINTUEV_INDIVIDUAL; en los env master/charger se
// compila pero nadie la llama.
// =========================================================================
#pragma once

#include <stddef.h>
#include <stdint.h>

namespace pintuev {
namespace loopback {

enum class Dir : uint8_t { TO_CHARGER = 0, TO_MASTER = 1 };

// Encola una trama (copia). false si la cola está llena o la trama no cabe.
bool push(Dir dir, const uint8_t* frame, size_t len);
// Saca la trama más vieja a `out`. Devuelve su largo, 0 si no hay.
size_t pop(Dir dir, uint8_t* out, size_t cap);

}  // namespace loopback
}  // namespace pintuev
