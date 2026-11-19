// Comandos por serial para recuperación (115200 baudios, fin de línea \n):
//   status | setpass <p> | setsite <id> | setbroker <host> <port> | showkey | factoryreset
#pragma once

namespace master {

void cliLoop();
void printStatus();

}  // namespace master
