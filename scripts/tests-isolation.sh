#!/bin/bash
# Étape 7 T7.11 — test d'isolation DE BOUT EN BOUT entre organisations, sur une copie JETABLE (jamais la prod).
#
#   scripts/tests-isolation.sh [dossier app] [image] [dossier de sortie]
#   ex. scripts/tests-isolation.sh (notes internes) crm-crm-app:org-t78
#   image « source » : le code du dossier, construit et servi dans crm-outils:latest (correctif pas encore en image).
#
# 1) réseau docker INTERNE jetable (aucun accès dehors : rien ne peut être envoyé) + postgres:16-alpine jetable
#    (tmpfs) ; 2) toutes les migrations du dossier (crm-outils:latest) ; 3) jeu synthétique A (org_principale, marqueurs
#    « MARQUEUR-OPERATRICE-… ») / B (creerOrganisation) : app/scripts/isolation-jeu.ts ; 4) l'image du CRM sur cette base,
#    env MINIMAL de test (APP_ENV=staging, AUTH_SECRET jetable, aucun volume ni .env de la prod, aucun port publié) ;
#    5) parcours de toutes les pages app/(app) et API GET (liste générée) en ADMIN de B seulement, par jeton ET par
#    mot de passe : app/scripts/isolation-parcours.mjs ; 6) tout est supprimé, quoi qu'il arrive.
# Sortie 0 seulement si aucune fuite (et aucun id de A accepté) ; rapport TSV : URL, code, fuite oui/non.
set -euo pipefail
RACINE="$(cd "$(dirname "$0")/.." && pwd)"
# Verrou facultatif « un seul travail lourd à la fois » : scripts/lourd.sh s'il existe (non livré).
[ -n "${VERROU_LOURD_TENU:-}" ] || [ ! -x "$RACINE/scripts/lourd.sh" ] || exec "$RACINE/scripts/lourd.sh" "$(readlink -f "$0")" "$@"
APP="${1:-$RACINE/app}"
IMAGE="${2:-crm-crm-app:org-t78}"
SORTIE="${3:-$(mktemp -d /tmp/tests-isolation-XXXXXX)}"
N=$$
NET="crm-iso-net-$N"; PG="crm-iso-pg-$N"; APPC="crm-iso-app-$N"
mkdir -p "$SORTIE"; chmod 777 "$SORTIE"
nettoyer() {
  docker rm -f "$APPC" "$PG" >/dev/null 2>&1 || true
  docker network rm "$NET" >/dev/null 2>&1 || true
}
trap nettoyer EXIT
# Secrets JETABLES (jamais ceux de la prod), régénérés à chaque passage.
SECRET=$(head -c 32 /dev/urandom | base64 | tr -d '/+=')
MDP="iso-$(head -c 12 /dev/urandom | base64 | tr -d '/+=')"
URL="postgresql://iso:iso@$PG:5432/isolation?schema=public"

docker network create --internal "$NET" >/dev/null
docker run -d --rm --name "$PG" --network "$NET" -e POSTGRES_USER=iso -e POSTGRES_PASSWORD=iso -e POSTGRES_DB=isolation \
  --tmpfs /var/lib/postgresql/data postgres:16-alpine >/dev/null
for _ in $(seq 1 60); do docker exec "$PG" pg_isready -U iso -d isolation >/dev/null 2>&1 && break; sleep 0.5; done

outils() {
  docker run --rm --network "$NET" -e DATABASE_URL="$URL" -e APP_ENV=test -e PRISMA_HIDE_UPDATE_MESSAGE=1 \
    -v "$APP/src:/app/src:ro" -v "$APP/prisma:/app/prisma" -v "$APP/scripts:/app/scripts:ro" -v "$APP/tsconfig.json:/app/tsconfig.json:ro" \
    -v "$SORTIE:/sortie" -w /app --entrypoint sh crm-outils:latest -c "$1"
}
echo "→ migrations + jeu synthétique A/B"
outils "npx prisma generate >/dev/null && npx prisma migrate deploy >/dev/null && npx tsx scripts/isolation-jeu.ts /sortie/jeu.json '$MDP'"

echo "→ copie jetable du CRM ($IMAGE)"
ENV_APP=(-e NODE_ENV=production -e APP_ENV=staging -e DATABASE_URL="$URL" -e AUTH_SECRET="$SECRET"
  -e AUTH_URL="http://$APPC:3000" -e AUTH_TRUST_HOST=true -e SMS_ENABLED=false
  -e SUPERADMIN_EMAIL=superadmin-iso@test.local -e INTAKE_SECRET="iso-$N")
if [ "${RLS_APP:-0}" = "1" ]; then
  # Application en rôle crm_app (non propriétaire, filtré par RLS) ; DATABASE_URL (propriétaire) = migrations + prismaPlateforme.
  docker exec -i "$PG" psql -q -U iso -d isolation -v ON_ERROR_STOP=1 -v pw="app-$N" < "$(dirname "$APP")/migrations-manuelles/2026-11-16-crm-app.sql" >/dev/null
  ENV_APP+=(-e DATABASE_URL_APP="postgresql://crm_app:app-$N@$PG:5432/isolation?schema=public")
  echo "  application en crm_app (RLS)"
fi
if [ "$IMAGE" = "source" ]; then
  # Code du DOSSIER (correctifs pas encore dans une image) : next build + next start dans crm-outils:latest
  # (aucune image construite ; le dossier est monté en lecture seule et copié dans le conteneur).
  docker run -d --name "$APPC" --network "$NET" "${ENV_APP[@]}" -e NEXT_TELEMETRY_DISABLED=1 \
    -v "$APP:/source:ro" -w /app --entrypoint sh crm-outils:latest -c \
    "rm -rf /app/src /app/prisma /app/public && cp -r /source/src /source/prisma /source/public /source/next.config.mjs /source/package.json /app/ && npx prisma generate >/dev/null && npx next build >/tmp/build.log 2>&1 || { tail -40 /tmp/build.log; exit 1; }; exec npx next start -p 3000" >/dev/null
  ATTENTE=900
else
  docker run -d --name "$APPC" --network "$NET" "${ENV_APP[@]}" "$IMAGE" >/dev/null
  ATTENTE=180
fi
OK=0
for _ in $(seq 1 $ATTENTE); do
  if docker exec "$APPC" node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>r.json()).then(j=>process.exit(j.ok?0:1)).catch(()=>process.exit(1))" 2>/dev/null; then OK=1; break; fi
  docker ps -q --filter "name=^$APPC$" | grep -q . || break
  sleep 1
done
if [ "$OK" != 1 ]; then echo "✗ la copie ne démarre pas :"; docker logs "$APPC" 2>&1 | tail -30; exit 2; fi

echo "→ parcours (ADMIN de B seulement : jeton + mot de passe)"
set +e
docker run --rm --network "$NET" -v "$APP/src:/src:ro" -v "$APP/scripts:/s:ro" -v "$SORTIE:/sortie" -w /app --entrypoint sh crm-outils:latest -c \
  "cp /s/isolation-parcours.mjs /app/isolation-parcours.mjs && node /app/isolation-parcours.mjs http://$APPC:3000 /src /sortie/jeu.json '$SECRET' '$MDP' /sortie/rapport.tsv"
CODE=$?
set -e
docker logs "$APPC" > "$SORTIE/app.log" 2>&1 || true
echo "Rapport : $SORTIE/rapport.tsv (journal de la copie : $SORTIE/app.log)"
exit $CODE
