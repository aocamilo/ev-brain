#!/usr/bin/env bash
# Crea (o rota) la credencial MQTT del maestro de un conjunto.
# usuario = site_id; el ACL solo le deja tocar sites/<site_id>/#.
#   ./scripts/mqtt-add-site.sh <site_id>
set -euo pipefail
cd "$(dirname "$0")/.."
SITE="${1:?uso: $0 <site_id>}"
if [[ ! "$SITE" =~ ^[a-z0-9-]+$ || "$SITE" == "api" ]]; then
  echo "site_id inválido (solo a-z 0-9 -, y no 'api')"; exit 1
fi
PASS="$(openssl rand -hex 16)"
docker compose exec -T mosquitto mosquitto_passwd -b /mosquitto/config/passwd "$SITE" "$PASS"
docker compose kill -s HUP mosquitto >/dev/null   # recarga passwd sin cortar conexiones
echo "Configurar en el panel del maestro (http://pintuev.local):"
echo "  Broker:   $(grep '^APP_HOST=' .env | cut -d= -f2-)"
echo "  Puerto:   8883   TLS: sí"
echo "  Sitio:    $SITE"
echo "  Usuario:  $SITE"
echo "  Clave:    $PASS"
echo "  CA:       contenido de infra/prod/mosquitto/certs/ca.crt"
