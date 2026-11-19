#!/usr/bin/env bash
# Actualizar el servidor a lo último de la rama actual.
set -euo pipefail
cd "$(dirname "$0")/.."
git pull --ff-only
docker compose up -d --build
docker image prune -f >/dev/null
docker compose ps
