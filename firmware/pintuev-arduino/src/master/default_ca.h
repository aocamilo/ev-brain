// =========================================================================
// Servidor MQTT por defecto de un maestro recién flasheado (o tras
// factoryreset). Solo se usa si NVS no tiene valor propio: lo configurado
// desde la web/serial siempre manda.
//
// La CA es la del broker de producción (infra/prod/scripts/gen-mqtt-certs.sh).
// Es el certificado PÚBLICO: la llave privada (ca.key) nunca sale del servidor.
// Regenerar este archivo si se cambia la CA:
//   firmware/pintuev-arduino/scripts/update-default-ca.sh <ca.crt>
// =========================================================================
#pragma once

#ifndef PINTUEV_DEFAULT_MQTT_HOST
#define PINTUEV_DEFAULT_MQTT_HOST ""
#endif
#ifndef PINTUEV_DEFAULT_MQTT_PORT
#define PINTUEV_DEFAULT_MQTT_PORT 1883
#endif
#ifndef PINTUEV_DEFAULT_MQTT_TLS
#define PINTUEV_DEFAULT_MQTT_TLS 0
#endif

static const char DEFAULT_MQTT_CA_PEM[] = R"PEM(
-----BEGIN CERTIFICATE-----
MIIDFzCCAf+gAwIBAgIUBOVDfkiSTfNVvHgUB9miki6T93EwDQYJKoZIhvcNAQEL
BQAwGzEZMBcGA1UEAwwQUElOVFUgRVYgTVFUVCBDQTAeFw0yNjEyMDMxNjA4MTRa
Fw0zNjExMzAxNjA4MTRaMBsxGTAXBgNVBAMMEFBJTlRVIEVWIE1RVFQgQ0EwggEi
MA0GCSqGSIb3DQEBAQUAA4IBDwAwggEKAoIBAQDlA9vKCFCBlyJMzj0WaW3cC75l
HTJddj9OOKS7dWGDte2lGN+FADyK5QNIzXsBjVylt0qZult22OZkUGqDts+PD+I/
VVwLLkpx+Q0z0E4H3Vu/hJVSALw6QoApyGGIdMKBqZi1CeEK+rDutfKbJ7b0mhuG
8clNvkV1UHC4H3ZBvKWtvTxxknI0c5orJFhTEVAfoVAGjSg/u5z9L3QD4NTpYh4F
Mzy7P4MHBeO+ziS3SCAemAxdShiYQ/6DNCu4pS7rbPUt20e9DgAD+97+rcbwvYEl
vxKzoCx0l6g1yjdoNqwSRTL1x2YJIBo8RuXxwlQfn766PLXv2Omc/2IbsGwFAgMB
AAGjUzBRMB0GA1UdDgQWBBTh3595NQmZFf8Sgju8OoZ+eiiWgDAfBgNVHSMEGDAW
gBTh3595NQmZFf8Sgju8OoZ+eiiWgDAPBgNVHRMBAf8EBTADAQH/MA0GCSqGSIb3
DQEBCwUAA4IBAQA5aHZeznG9FRGpSBDUk2wp+Qn5nMOPqqaqXy9+t7WSjrySqtGz
4QceLeaSPqeSUnkZl6OuCNSm4hBUXppoL0UY3xFpQby+0M5FOTRyvsKv9DkzQ9OY
ASssyrQlmXK37liuZFQyUarPGloGiSIIshvLK5UwoN+8ZWwhjdveu6k2XY/Vm/j8
M4d5eFzkstaigcK3xd8H+OFzAFad8im4xQhE4awKMx0KBhU6fI8r3An8pC4ENIbM
5Xi/Gsu6zkRM2zOZe/r/YVW3T/3kbSjoEwVLBtYY7qSt5wZu+azMZA75zyrmBAZW
1gX9ymldO4eOGhaYBfUmV77BRsAB3ny72Jxy
-----END CERTIFICATE-----
)PEM";
