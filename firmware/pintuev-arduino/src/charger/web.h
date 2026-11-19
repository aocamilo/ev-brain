// =========================================================================
// Servidor web local (puerto 80).
//
// Lectura (sin auth): GET /, GET /setup, GET /api
// Escritura (POST + HTTP Basic "admin":<admin_pass>):
//   /setAmp, /setPower, /setLimit   solo en modo autónomo
//   /setHomeWifi, /resetWifi, /setup, /reboot, /update   ambos modos
//   GET /scanWifi también exige auth (escaneo asíncrono)
// =========================================================================
#pragma once

namespace web {
void begin();
void loop();
}  // namespace web
