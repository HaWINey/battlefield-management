#!/bin/sh
# Vérifie AVANT un build/déploiement que schema.prisma est entièrement couvert par les migrations
# (sinon l'entrypoint refuserait de démarrer). Base « ombre » temporaire, jamais la prod.
#   scripts/verifier-migrations.sh   → 0 si OK, 1 si une migration manque
set -eu
RACINE="$(cd "$(dirname "$0")/.." && pwd)"; ENV_FILE="${ENV_FILE:-$RACINE/.env}"
cd "$RACINE/app"
PW=$(grep '^POSTGRES_PASSWORD=' "$ENV_FILE" | cut -d= -f2-)
U=$(grep '^POSTGRES_USER=' "$ENV_FILE" | cut -d= -f2-); U=${U:-crm}
OMBRE="crm_ombre_$$"
docker exec crm-postgres createdb -U "$U" "$OMBRE"
trap 'docker exec crm-postgres dropdb -U "$U" --if-exists "$OMBRE" >/dev/null 2>&1 || true' EXIT
SQL=$(docker run --rm --network crm_crm -e PRISMA_HIDE_UPDATE_MESSAGE=1 -v "$PWD/prisma:/w" --entrypoint prisma crm-crm-app:latest \
  migrate diff --from-migrations /w/migrations --to-schema-datamodel /w/schema.prisma \
  --shadow-database-url "postgresql://$U:$PW@crm-postgres:5432/$OMBRE" --script)
if printf '%s\n' "$SQL" | grep -qvE "^[[:space:]]*(--.*)?$"; then
  echo "✗ schema.prisma a changé sans migration. Lancer : scripts/nouvelle-migration.sh <nom>"
  printf '%s\n' "$SQL" | grep -vE "^[[:space:]]*(--.*)?$" | sed 's/^/    /' | head -30
  exit 1
fi
echo "✓ Migrations à jour avec schema.prisma."
