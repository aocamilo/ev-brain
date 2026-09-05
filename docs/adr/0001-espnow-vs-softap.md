# ADR 0001: ESP-NOW en vez de SoftAP para el bus local

## Estado
Aceptado

## Contexto

La ESP32 Central necesita comunicarse con 21-60 cargadores que **no tienen acceso al WiFi del conjunto** (decisión de producto: red aislada, sin depender de infraestructura de terceros). La central, además, necesita WiFi en modo STA para su uplink hacia el servidor, y la ESP32 solo tiene **una radio física** compartida entre todos los modos.

## Opciones consideradas

1. **SoftAP**: la central crea su propia red WiFi y los cargadores se asocian como clientes.
2. **ESP-NOW**: protocolo de Espressif sin conexión, basado en tramas de bajo overhead sobre 802.11, sin necesidad de asociación WiFi tradicional.

## Decisión

ESP-NOW.

## Justificación

- **SoftAP tiene un límite duro de ~10 clientes asociados simultáneamente** en la ESP32. Con 21-60 cargadores, queda descartado de raíz.
- ESP-NOW no tiene ese límite de asociación (aunque sí un límite de 20 *peers unicast registrados a la vez*, resuelto con un pool LRU — ver [10-protocolo-espnow.md](../10-protocolo-espnow.md)).
- ESP-NOW puede coexistir en la misma radio que el modo STA (compartiendo canal), permitiendo que la central mantenga su uplink WiFi normal sin sacrificar el bus local.
- Overhead de tramas mucho menor que TCP/IP sobre WiFi tradicional — relevante para 60 nodos reportando telemetría cada 5 s.

## Consecuencias

- El canal de ESP-NOW queda atado al canal WiFi del modo STA, lo que exige un mecanismo de descubrimiento y re-sincronización de canal (ver el mismo documento).
- Hay que implementar autenticación y anti-replay en capa de aplicación (HMAC + `seq`), porque el cifrado nativo de ESP-NOW no escala a 60 peers cifrados.
- Se requiere un pool LRU de peers para trabajar bajo el límite real de 20 peers en total (19 unicast + 1 reservado de forma permanente para broadcast, ver [10-protocolo-espnow.md](../10-protocolo-espnow.md)).
