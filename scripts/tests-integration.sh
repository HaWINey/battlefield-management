#!/bin/bash
# Tests d'intégration sur une base Postgres JETABLE (étape 0 : « base de test isolée, jamais la prod »).
#
#   scripts/tests-integration.sh [dossier app] [filtre vitest]
#   ex. scripts/tests-integration.sh (notes internes) accounting
#
# 1) démarre un conteneur postgres:16-alpine temporaire (aucun port publié, réseau crm_crm)
#    et un MinIO jetable (pilote de stockage s3 : lib/storage/*.int.test.ts ; SANS_MINIO=1 pour s'en passer ;
#    MINIO_IMAGE pour changer d'image — minio/minio n'est plus téléchargeable sur Docker Hub) ;
# 2) applique TOUTES les migrations (prisma migrate deploy), triggers compris ;
# 3) lance vitest -c vitest.int.config.ts (fichiers *.int.test.ts) dans l'image crm-outils:latest,
#    avec le src/prisma du dossier donné ; 4) supprime le conteneur, quoi qu'il arrive.
set -euo pipefail
RACINE="$(cd "$(dirname "$0")/.." && pwd)"
# Verrou facultatif « un seul travail lourd à la fois » : scripts/lourd.sh s'il existe (non livré).
[ -n "${VERROU_LOURD_TENU:-}" ] || [ ! -x "$RACINE/scripts/lourd.sh" ] || exec "$RACINE/scripts/lourd.sh" "$(readlink -f "$0")" "$@"
APP="${1:-$RACINE/app}"; shift || true
NOM="crm-test-pg-$$"
MINIO="minio-test-$$"
trap 'docker rm -f "$NOM" "$MINIO" >/dev/null 2>&1 || true' EXIT
docker run -d --rm --name "$NOM" --network crm_crm -e POSTGRES_USER=test -e POSTGRES_PASSWORD=test -e POSTGRES_DB=test \
  --tmpfs /var/lib/postgresql/data postgres:16-alpine >/dev/null
for _ in $(seq 1 60); do docker exec "$NOM" pg_isready -U test -d test >/dev/null 2>&1 && break; sleep 0.5; done
URL="postgresql://test:test@$NOM:5432/test"
# Dépendances du dossier testé absentes de l'image outils (ajoutées depuis son dernier build) : installées à la volée.
MANQUANTS='M=$(node -e "const d=require(\"/tmp/app-package.json\").dependencies||{};console.log(Object.keys(d).filter(n=>{try{require.resolve(n+\"/package.json\");return false}catch{return true}}).map(n=>n+\"@\"+d[n]).join(\" \"))"); [ -z "$M" ] || npm i --no-save --no-audit --no-fund $M >/dev/null 2>&1;'
S3_ENV=()
if [ "${SANS_MINIO:-0}" != "1" ]; then
  docker run -d --rm --name "$MINIO" --network crm_crm -e MINIO_ROOT_USER=minio-test -e MINIO_ROOT_PASSWORD=minio-test-secret \
    "${MINIO_IMAGE:-pgsty/minio:RELEASE.2026-08-04T00-00-00Z}" server /data >/dev/null
  for _ in $(seq 1 60); do docker exec "$MINIO" mc ready local >/dev/null 2>&1 && break; sleep 0.5; done
  S3_ENV=(-e S3_TEST_ENDPOINT="http://$MINIO:9000" -e S3_TEST_ACCESS_KEY_ID=minio-test -e S3_TEST_SECRET_ACCESS_KEY=minio-test-secret)
fi
APP_ENV_RLS=()
if [ "${RLS_APP:-0}" = "1" ]; then
  # Client de l'application en crm_app (non propriétaire, filtré par RLS) ; DATABASE_URL (propriétaire) = migrations + prismaPlateforme.
  docker run --rm --network crm_crm -e DATABASE_URL="$URL" -v "$APP/prisma:/app/prisma" -v "$APP/package.json:/tmp/app-package.json:ro" \
    -w /app --entrypoint sh crm-outils:latest -c "npx prisma migrate deploy >/dev/null"
  docker exec -i "$NOM" psql -q -U test -d test -v ON_ERROR_STOP=1 -v pw=test < "$(dirname "$APP")/migrations-manuelles/2026-11-16-crm-app.sql" >/dev/null
  APP_ENV_RLS=(-e DATABASE_URL_APP="postgresql://crm_app:test@$NOM:5432/test")
  echo "→ client de l'application en crm_app (RLS)"
fi
# Repli implicite sur l'opératrice (lib/organisation/repli.ts) : strict par défaut avec APP_ENV=test ;
# ORG_REPLI_OPERATRICE=journal scripts/tests-integration.sh … = ancien comportement (Exemple + avertissement), pour comparer.
docker run --rm --network crm_crm -e DATABASE_URL="$URL" "${APP_ENV_RLS[@]}" -e APP_ENV=test -e ORG_REPLI_OPERATRICE="${ORG_REPLI_OPERATRICE:-}" "${S3_ENV[@]}" \
  -v "$APP/src:/app/src" -v "$APP/prisma:/app/prisma" -v "$APP/tsconfig.json:/app/tsconfig.json" \
  -v "$APP/vitest.int.config.ts:/app/vitest.int.config.ts" -v "$APP/package.json:/tmp/app-package.json:ro" \
  -w /app --entrypoint sh crm-outils:latest -c \
  "$MANQUANTS npx prisma generate >/dev/null && npx prisma migrate deploy >/dev/null && npx vitest run -c vitest.int.config.ts --reporter=verbose $*"
