#!/usr/bin/env bash
# Reconstruye y reinicia con el código que hay en /opt/ev-brain.
# Flujo normal (desde el Mac):  git push prod <rama>  &&  ssh root@<ip> /opt/ev-brain/infra/prod/scripts/deploy.sh
# El repo del servidor recibe el push directo (receive.denyCurrentBranch=updateInstead).
# Si en cambio el servidor clona desde GitHub (deploy key), se hace pull primero.
set -euo pipefail
cd "$(dirname "$0")/.."
if git rev-parse --abbrev-ref --symbolic-full-name @{u} >/dev/null 2>&1; then
  git pull --ff-only
fi
git log --oneline -1
docker compose up -d --build
docker image prune -f >/dev/null
docker compose ps
