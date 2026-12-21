#!/bin/bash
# Crée (ou remet) dans la base de STAGING les rôles Postgres que l'app attend : crm_app (RLS), mcp_readonly, crm_portail.
# Mêmes scripts que la prod (migrations-manuelles/), mots de passe de staging (STAGING_APP_PASSWORD / STAGING_MCP_PASSWORD,
# mêmes valeurs par défaut que docker-compose.staging.yml). Idempotent : à relancer après chaque restauration de la base.
set -euo pipefail
cd "$(dirname "$0")/.."
PG=crm-staging-postgres
[ "$(docker inspect -f '{{.State.Running}}' $PG 2>/dev/null)" = true ] || { echo "✗ $PG ne tourne pas (démarrer le staging d'abord)"; exit 1; }
# Garde-fou : jamais la base de prod.
[ "$PG" = crm-staging-postgres ] || exit 1
docker exec $PG psql -X -U crm -d crm -qtAc "DO \$\$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='crm_portail') THEN CREATE ROLE crm_portail NOLOGIN; END IF; END \$\$;"
docker exec -i $PG psql -X -U crm -d crm -q -v ON_ERROR_STOP=1 -v pw="${STAGING_APP_PASSWORD:-staging-app}" < migrations-manuelles/2026-11-16-crm-app.sql
docker exec -i $PG psql -X -U crm -d crm -q -v ON_ERROR_STOP=1 -v pw="${STAGING_MCP_PASSWORD:-staging-mcp}" < migrations-manuelles/2026-11-15-mcp-readonly.sql
echo "✓ rôles crm_app, mcp_readonly et crm_portail prêts dans la base de staging"
