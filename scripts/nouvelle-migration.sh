#!/bin/sh
# Crée une migration Prisma versionnée après une modification de app/prisma/schema.prisma.
#   scripts/nouvelle-migration.sh <nom_court>      ex. ajout_champ_permis
# Calcule le SQL entre les migrations existantes et le schéma (base « ombre » temporaire,
# jamais la prod), l'écrit dans app/prisma/migrations/<horodatage>_<nom>/migration.sql et
# signale les instructions dangereuses (DROP, changement de type, NOT NULL sans défaut).
# RELIRE le SQL, puis git commit, puis build/déploiement (l'entrypoint l'applique après pg_dump).
set -eu
NOM="${1:?nom de la migration requis (lettres, chiffres, _)}"
echo "$NOM" | grep -qE '^[a-z0-9_]+$' || { echo "✗ nom invalide (a-z, 0-9, _)"; exit 1; }
RACINE="$(cd "$(dirname "$0")/.." && pwd)"; ENV_FILE="${ENV_FILE:-$RACINE/.env}"
cd "$RACINE/app"
DOSSIER="prisma/migrations/$(date -u +%Y%m%d%H%M%S)_$NOM"
PW=$(grep '^POSTGRES_PASSWORD=' "$ENV_FILE" | cut -d= -f2-)
U=$(grep '^POSTGRES_USER=' "$ENV_FILE" | cut -d= -f2-); U=${U:-crm}
OMBRE="crm_ombre_$$"
docker exec crm-postgres createdb -U "$U" "$OMBRE"
trap 'docker exec crm-postgres dropdb -U "$U" --if-exists "$OMBRE" >/dev/null 2>&1 || true' EXIT
SQL=$(docker run --rm --network crm_crm -e PRISMA_HIDE_UPDATE_MESSAGE=1 -v "$PWD/prisma:/w" --entrypoint prisma crm-crm-app:latest \
  migrate diff --from-migrations /w/migrations --to-schema-datamodel /w/schema.prisma \
  --shadow-database-url "postgresql://$U:$PW@crm-postgres:5432/$OMBRE" --script)
if ! printf '%s\n' "$SQL" | grep -qvE "^[[:space:]]*(--.*)?$"; then
  echo "✓ Rien à migrer : schema.prisma correspond déjà aux migrations."
  exit 0
fi
mkdir -p "$DOSSIER"
printf '%s\n' "$SQL" > "$DOSSIER/migration.sql"
echo "✓ Migration créée : app/$DOSSIER/migration.sql"
echo "────────────────────────────────────────"
cat "$DOSSIER/migration.sql"
echo "────────────────────────────────────────"
if grep -qiE "DROP (TABLE|COLUMN|TYPE)|ALTER COLUMN .* (TYPE|SET NOT NULL)|DROP DEFAULT" "$DOSSIER/migration.sql"; then
  echo "⚠ ATTENTION : instructions qui peuvent PERDRE des données ou échouer sur des lignes existantes :"
  grep -niE "DROP (TABLE|COLUMN|TYPE)|ALTER COLUMN .* (TYPE|SET NOT NULL)|DROP DEFAULT" "$DOSSIER/migration.sql" | sed 's/^/    /'
  echo "  → faire valider par l'admin AVANT de déployer (ou réécrire le SQL : renommer au lieu de supprimer, etc.)."
fi
