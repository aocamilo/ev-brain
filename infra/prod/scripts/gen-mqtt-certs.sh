#!/usr/bin/env bash
# CA propia + certificado del broker MQTT (8883). El maestro verifica el
# broker con mosquitto/certs/ca.crt (pegarlo en su panel, campo "CA").
# El certificado lleva el host como DNS y, si es <ip>.sslip.io, también la IP.
# Idempotente: si ya hay CA no la regenera (los maestros no se rompen).
# Para un host nuevo (cuando llegue el dominio): ./gen-mqtt-certs.sh <host> --renew-server
set -euo pipefail
cd "$(dirname "$0")/../mosquitto"
HOST="${1:?uso: $0 <host> [--renew-server]}"
mkdir -p certs && cd certs

if [[ ! -f ca.key ]]; then
  openssl req -x509 -newkey rsa:2048 -nodes -days 3650 \
    -subj "/CN=PINTU EV MQTT CA" -keyout ca.key -out ca.crt 2>/dev/null
  echo "✓ CA creada"
fi

if [[ ! -f server.crt || "${2:-}" == "--renew-server" ]]; then
  SAN="DNS:$HOST"
  IP="$(echo "$HOST" | sed -nE 's/^([0-9]+)-([0-9]+)-([0-9]+)-([0-9]+)\.sslip\.io$/\1.\2.\3.\4/p')"
  [[ -n "$IP" ]] && SAN="$SAN,IP:$IP"
  openssl req -newkey rsa:2048 -nodes -subj "/CN=$HOST" -keyout server.key -out server.csr 2>/dev/null
  printf "subjectAltName=%s\nextendedKeyUsage=serverAuth\n" "$SAN" > ext.cnf
  openssl x509 -req -in server.csr -CA ca.crt -CAkey ca.key -CAcreateserial \
    -days 1825 -extfile ext.cnf -out server.crt 2>/dev/null
  rm -f server.csr ext.cnf
  chmod 644 server.key
  echo "✓ certificado del broker para $SAN"
fi
