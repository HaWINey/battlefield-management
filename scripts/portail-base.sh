#!/bin/sh
# Applique app/prisma/portail/portail-base.sql (vues du portail + rôle crm_portail en lecture seule).
#
#   scripts/portail-base.sh <conteneur-postgres> <fichier-mot-de-passe>
#
# Le mot de passe est LU dans un fichier (droits 600) et passé par variable d'environnement :
# il n'apparaît ni dans la ligne de commande, ni dans le SQL, ni à l'écran.
# ⚠ Sur la VRAIE base (crm-postgres) : seulement sur feu vert de l'admin, au moment de la mise en ligne.
set -eu
PG="${1:?conteneur postgres requis (ex. banc-portail-pg)}"
FICHIER="${2:?fichier du mot de passe requis}"
[ -f "$FICHIER" ] || { echo "✗ fichier introuvable : $FICHIER"; exit 1; }
DOSSIER=$(dirname "$0")
PORTAIL_MDP=$(cat "$FICHIER")
export PORTAIL_MDP
docker exec -i -e PORTAIL_MDP "$PG" sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" "$POSTGRES_DB"' < "$DOSSIER/../app/prisma/portail/portail-base.sql"
