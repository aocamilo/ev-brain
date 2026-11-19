#!/usr/bin/env bash
# Backup de Postgres a infra/prod/backups/, conserva 14 días.
# Cron sugerido (crontab -e):  15 3 * * * /opt/ev-brain/infra/prod/scripts/backup-db.sh
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p backups
F="backups/ev_brain-$(date +%Y%m%d-%H%M%S).sql.gz"
docker compose exec -T postgres pg_dump -U ev ev_brain | gzip > "$F"
find backups -name 'ev_brain-*.sql.gz' -mtime +14 -delete
echo "✓ $F"
