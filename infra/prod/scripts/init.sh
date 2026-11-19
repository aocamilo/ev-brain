#!/usr/bin/env bash
# Primera vez en el servidor: genera .env con secretos, certificados TLS de
# MQTT y el usuario "api" del broker. Idempotente: no pisa lo que ya existe.
#   ./scripts/init.sh <APP_HOST>        p. ej. ./scripts/init.sh 5-75-12-34.sslip.io
set -euo pipefail
cd "$(dirname "$0")/.."

HOST="${1:-}"
if [[ -z "$HOST" ]]; then echo "uso: $0 <APP_HOST>"; exit 1; fi

rand() { openssl rand -hex 32; }

if [[ ! -f .env ]]; then
  cp .env.example .env
  sed -i.bak \
    -e "s|^APP_HOST=.*|APP_HOST=$HOST|" \
    -e "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(rand)|" \
    -e "s|^MQTT_API_PASSWORD=.*|MQTT_API_PASSWORD=$(rand)|" \
    -e "s|^BETTER_AUTH_SECRET=.*|BETTER_AUTH_SECRET=$(rand)|" \
    -e "s|^FIRMWARE_URL_SECRET=.*|FIRMWARE_URL_SECRET=$(rand)|" \
    .env && rm -f .env.bak
  chmod 600 .env
  echo "✓ .env creado (completar GOOGLE_* y WOMPI_* antes de levantar)"
else
  echo "· .env ya existe, no se toca"
fi

./scripts/gen-mqtt-certs.sh "$HOST"

# Usuario de la API en el broker (la clave sale del .env).
MQTT_API_PASSWORD="$(grep '^MQTT_API_PASSWORD=' .env | cut -d= -f2-)"
touch mosquitto/passwd
docker run --rm -v "$PWD/mosquitto:/m" eclipse-mosquitto:2.0 \
  mosquitto_passwd -b /m/passwd api "$MQTT_API_PASSWORD"
chmod 700 mosquitto/passwd 2>/dev/null || true
# El broker corre como uid 1883 y tiene que poder leer passwd/acl/certs.
chown -R 1883:1883 mosquitto 2>/dev/null || sudo chown -R 1883:1883 mosquitto
echo "✓ usuario MQTT 'api' listo"
echo
echo "Siguiente: completar GOOGLE_* y WOMPI_* en infra/prod/.env y correr"
echo "  docker compose up -d --build"
