# Seguridad

## Bus local (ESP-NOW)

- **Autenticación por HMAC de aplicación**, no por el cifrado nativo de ESP-NOW (limitado a pocos peers cifrados, insuficiente para 60 nodos). Ver [10-protocolo-espnow.md](./10-protocolo-espnow.md).
- **Clave de sitio**: cada conjunto tiene una clave simétrica única, generada en el aprovisionamiento del conjunto y grabada en la central y en cada cargador durante su alta (`JOIN`/`JOIN_ACK`). Nunca viaja por el aire en texto plano — se graba por USB/serial al aprovisionar cada dispositivo.
- **Anti-replay** con contador `seq` monotónico y ventana deslizante por `charger_id`, persistido en NVS para sobrevivir reinicios.
- El radio de alcance de ESP-NOW (decenas de metros) limita naturalmente la superficie de ataque a quien tenga acceso físico cercano al conjunto — no es un vector remoto.

## Uplink (Central ↔ Servidor)

- **TLS obligatorio** en la conexión MQTT (puerto 8883). Sin TLS, no se acepta la conexión.
- Cada central se autentica al broker con **credenciales propias por conjunto** (no compartidas entre conjuntos), generadas en el aprovisionamiento. Rotación de credenciales a definir en el plan del backend.
- ACLs del broker: cada central solo puede publicar/suscribirse bajo su propio `sites/{site_id}/...` — una central comprometida no puede leer ni interferir con otro conjunto.

## Servidor / App

- JWT para sesiones de usuario, con expiración corta y refresh.
- Row-level de autorización por `site_id` en cada endpoint — un administrador de conjunto nunca puede leer/escribir datos de otro conjunto; un residente nunca puede leer datos de otro residente.
- Webhooks de WOMPI validados por firma antes de acreditar saldo (ver [33-pagos-wompi.md](./33-pagos-wompi.md)).
- Secretos (credenciales MQTT, claves de sitio, credenciales WOMPI) fuera del código fuente, gestionados como variables de entorno/secret manager — a definir en [70-operacion-y-despliegue.md](./70-operacion-y-despliegue.md).

## Seguridad eléctrica (failsafe, no solo ciberseguridad)

El aspecto más crítico de este sistema no es la confidencialidad de los datos sino que **un fallo de software o de comunicación nunca debe traducirse en una condición eléctrica insegura**:

- Los cargadores tienen failsafe **local y autónomo** (degradar a `I_MIN` a los 10 s sin comunicación, cortar a los 30 s) — no dependen de que la central les diga explícitamente que paren. Ver [12-firmware-cargador.md](./12-firmware-cargador.md).
- El commit en dos fases del rebalanceo nunca autoriza corriente nueva sin confirmar, con datos de telemetría reales, que la corriente existente bajó. Ver [50-algoritmo-reparto-carga.md](./50-algoritmo-reparto-carga.md).
- Watchdog de hardware en la central: un cuelgue de software se traduce en un reinicio, no en un estado indefinido reteniendo autorizaciones inválidas.
