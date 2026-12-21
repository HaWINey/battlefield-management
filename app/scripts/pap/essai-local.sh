#!/bin/sh
# Plan 18 (porte-à-porte), chantier A : lance un script d'import PAP avec le code de CE worktree (avant qu'il soit dans
# l'image crm-outils:latest), sur une base NOMMÉE (jamais la prod par défaut).
#
#   app/scripts/pap/essai-local.sh <base> <script.ts> [arguments…]
#   ex. app/scripts/pap/essai-local.sh crm_pap_donnees import-rqa.ts --fichier=/cache/rqa/RQA_CSV.zip
#
# Monte app/src/lib/pap et app/scripts/pap du worktree dans l'image outils, et le cache des téléchargements sur /cache
# (PAP_CACHE, défaut $HOME/pap-cache). Une fois fusionné et l'image outils reconstruite,
# utiliser scripts/crm-script.sh (voir README.md).
set -eu
BASE="${1:?nom de la base requis (ex. crm_pap_donnees)}"; shift
SCRIPT="${1:?script requis (ex. import-rqa.ts)}"; shift
[ "$BASE" = "crm" ] && { echo "✗ refus : base de prod. Utiliser crm-script.sh pour la prod." >&2; exit 2; }
ICI=$(cd "$(dirname "$0")" && pwd)
APP=$(cd "$ICI/../.." && pwd)
CACHE="${PAP_CACHE:-$HOME/pap-cache}"
mkdir -p "$CACHE"
ENV_FILE="${ENV_FILE:-$APP/../.env}"
PW=$(grep '^POSTGRES_PASSWORD=' "$ENV_FILE" | cut -d= -f2-)
U=$(grep '^POSTGRES_USER=' "$ENV_FILE" | cut -d= -f2-); U=${U:-crm}
exec docker run --rm -i --user 1000:1000 --network crm_crm \
  -e NODE_ENV=production \
  -e DATABASE_URL="postgresql://$U:$PW@crm-postgres:5432/$BASE?schema=public" \
  -e DATABASE_URL_APP= \
  -e PAP_CACHE=/cache \
  -v "$APP/src/lib/pap":/app/src/lib/pap:ro \
  -v "$APP/scripts/pap":/app/scripts/pap:ro \
  -v "$CACHE":/cache \
  crm-outils:latest npx tsx "scripts/pap/$SCRIPT" "$@"
