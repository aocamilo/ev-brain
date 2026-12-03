// Comandos por serial para recuperación (115200 baudios, fin de línea \n):
//   status | setpass <p> | setsite <id> | setbroker <host> <port> | showkey | factoryreset
#pragma once

namespace master {

void cliLoop();
void cliExecute(char* line);  // una línea ya leída (el equipo individual la recibe del CLI del cargador)
void printStatus();

}  // namespace master
