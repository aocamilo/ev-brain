// =========================================================================
// Publicaciones periódicas hacia el servidor:
//  - central/telemetry/batch  (binario, QoS0, cada 5 s) — lo parsea la API
//  - central/telemetry/detail (JSON por cargador, QoS0, cada 5 s) — informativo
//  - central/inventory        (JSON, QoS1 retained, al cambiar y cada 60 s)
// =========================================================================
#pragma once

namespace master {

void reportsLoop();
void reportsRequestInventory();  // marca el inventario como "cambiado"

}  // namespace master
