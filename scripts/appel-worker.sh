#!/bin/sh
# Appelle une route worker du CRM avec le secret lu dans le .env du dépôt (ou $ENV_FILE)
# (le secret n'est plus écrit en clair dans la crontab).
# Usage : appel-worker.sh <route>   ex. appel-worker.sh jobs | ads-sync
set -eu
RACINE="$(cd "$(dirname "$0")/.." && pwd)"; ENV_FILE="${ENV_FILE:-$RACINE/.env}"
CRM_URL="${CRM_URL:-http://localhost:3010}"
ROUTE="${1:?route requise (jobs, ads-sync, …)}"
S=$(grep '^INTAKE_SECRET=' "$ENV_FILE" | cut -d= -f2- | sed 's/^"//;s/"$//')
curl -s -X POST "$CRM_URL/api/worker/$ROUTE" \
  -H 'Content-Type: application/json' -H "x-worker-secret: $S"
echo
