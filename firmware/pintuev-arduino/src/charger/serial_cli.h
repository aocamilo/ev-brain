// =========================================================================
// Consola serial (115200) de provisión/diagnóstico, no bloqueante.
// Comandos: help, status, setid <n>, setkey <64hex>, setwifi <ssid> <pass>,
// clearwifi, setadmin <pass>, setappass <pass>, setcap <A>, reboot
// =========================================================================
#pragma once

namespace serial_cli {
void loop();
}
