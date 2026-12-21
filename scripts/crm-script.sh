#!/bin/sh
# Exécute un script TypeScript ponctuel (import, correction de données…) contre la base du CRM.
# L'image de production est allégée (pas de code source ni de tsx) : on passe par l'image
# « outils » (crm-outils:latest = étape build du Dockerfile, reconstruite à chaque déploiement).
#
#   scripts/crm-script.sh app/prisma/mon-script.ts [arguments…]
#
# Le script voit le code de l'image outils (src/ via ../src/…) + la base + les téléversements.
set -eu
FICHIER="${1:?chemin du script .ts requis}"; shift
[ -f "$FICHIER" ] || { echo "✗ $FICHIER introuvable" >&2; exit 1; }
NOM=$(basename "$FICHIER")
RACINE="$(cd "$(dirname "$0")/.." && pwd)"; ENV_FILE="${ENV_FILE:-$RACINE/.env}"
PW=$(grep '^POSTGRES_PASSWORD=' "$ENV_FILE" | cut -d= -f2-)
U=$(grep '^POSTGRES_USER=' "$ENV_FILE" | cut -d= -f2-); U=${U:-crm}
DB=$(grep '^POSTGRES_DB=' "$ENV_FILE" | cut -d= -f2-); DB=${DB:-crm}
# Cache des imports du porte-à-porte (plan 18 : RQA, rôles, permis ≈ 1,5 Go) : dossier de l'hôte, hors du volume des téléversements.
CACHE_PAP="${CACHE_PAP:-$HOME/pap-cache}"
if [ -d "$CACHE_PAP" ]; then set -- "$@"; MONTAGE_PAP="-v $CACHE_PAP:/pap-cache"; else MONTAGE_PAP=""; fi
# shellcheck disable=SC2086
exec docker run --rm -i --user 1000:1000 --network crm_crm $MONTAGE_PAP \
  --env-file "$ENV_FILE" \
  -e NODE_ENV=production \
  -e DATABASE_URL="postgresql://$U:$PW@crm-postgres:5432/$DB?schema=public" \
  -e DATABASE_URL_APP= \
  -v crm_crm_uploads:/app/uploads \
  -v "$(realpath "$FICHIER")":"/app/prisma/$NOM":ro \
  crm-outils:latest npx tsx "prisma/$NOM" "$@"
