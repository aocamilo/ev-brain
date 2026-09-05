# ADR 0003: MQTT sobre TLS para el uplink Central↔Servidor

## Estado
Aceptado

## Contexto

La ESP32 Central necesita un canal confiable hacia el servidor para: obtener configuración, solicitar/recibir autorizaciones (con implicación de dinero y seguridad), reportar telemetría de alta frecuencia, y que el servidor pueda enviar comandos de corte remoto. La conectividad del WiFi del conjunto no es 100% confiable.

## Opciones consideradas

1. **MQTT sobre TLS**, con un broker intermedio (EMQX/Mosquitto).
2. **WebSocket** directo contra el backend, sin broker.
3. **HTTPS por polling**.

## Decisión

MQTT sobre TLS.

## Justificación

- **Reconexión automática** manejada por el cliente MQTT, con estado consistente al reconectar (suscripciones persistentes con `clean_session=False` si se requiere).
- **QoS 1** garantiza entrega de mensajes de control críticos (autorizaciones, comandos de parada) sin que el firmware tenga que implementar su propia capa de reintentos/confirmación a mano.
- **Last Will and Testament**: el broker publica automáticamente que una central está `offline` si se desconecta de forma anómala — el servidor detecta centrales caídas sin necesitar polling activo.
- **Mensajes retenidos**: una central que reinicia recibe inmediatamente la última configuración conocida al suscribirse, sin esperar una acción activa del servidor.
- WebSocket habría exigido reimplementar manualmente reconexión, colas de reintento y detección de caída — trabajo que MQTT da de fábrica.
- HTTPS por polling introduce latencia inaceptable para comandos como "parar carga" y generaría mucho más tráfico innecesario con 21-60 cargadores reportando.

## Consecuencias

- Se requiere operar un broker MQTT (EMQX o Mosquitto) como pieza adicional de infraestructura, además de la API NestJS.
- El backend necesita un adaptador MQTT (`infrastructure/mqtt/`) que traduzca entre tópicos/payloads MQTT y los casos de uso del dominio.
- Los tópicos y su convención de nombres, QoS por tipo de mensaje, y el uso de retained/LWT quedan definidos en [20-protocolo-mqtt.md](../20-protocolo-mqtt.md).
