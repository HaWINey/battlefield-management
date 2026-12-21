#!/bin/sh
# Démarrage du CRM (depuis le 2026-11-06 : migrations versionnées Prisma, P5).
#   1. attendre la base
#   2. sauvegarde automatique (pg_dump) AVANT toute migration → /sauvegardes (backups/demarrage)
#   3. prisma migrate deploy : applique les migrations de prisma/migrations/ pas encore appliquées
#   4. contrôle d'écart : le schéma de l'image doit égaler la base, sinon ARRÊT
#      (schema.prisma modifié sans migration → créer la migration : scripts/nouvelle-migration.sh)
#   5. seed (idempotent), droits des téléversements, lancement en utilisateur « node »
set -eu
export PRISMA_HIDE_UPDATE_MESSAGE=1
URL_PG="${DATABASE_URL%%\?*}"   # psql / pg_dump refusent le paramètre ?schema=
DOSSIER_SAUV=/sauvegardes
GARDER_SAUV=15

echo "→ Attente de la base de données…"
ESSAIS=30
until psql "$URL_PG" -tAc "select 1" >/dev/null 2>&1; do
  ESSAIS=$((ESSAIS - 1))
  [ "$ESSAIS" -le 0 ] && { echo "✗ Base injoignable."; exit 1; }
  echo "  base pas encore prête, nouvelle tentative dans 2 s… ($ESSAIS restantes)"
  sleep 2
done

# Garde-fou : une base existante doit déjà être suivie par les migrations (_prisma_migrations).
# Sinon (image récente sur une base jamais « baselinée »), on n'applique rien à l'aveugle.
TABLES=$(psql "$URL_PG" -tAc "select count(*) from information_schema.tables where table_schema='public' and table_name <> '_prisma_migrations'")
SUIVIE=$(psql "$URL_PG" -tAc "select count(*) from information_schema.tables where table_schema='public' and table_name = '_prisma_migrations'")
if [ "$TABLES" -gt 0 ] && [ "$SUIVIE" = "0" ]; then
  echo "✗ ARRÊT : la base contient des tables mais n'est pas suivie par les migrations Prisma."
  echo "  Baseline unique (après pg_dump) : prisma migrate resolve --applied 0_init."
  exit 1
fi

# Sauvegarde avant migration (rotation : on garde les $GARDER_SAUV dernières).
EN_ATTENTE=$(prisma migrate status 2>&1 | grep -c "have not yet been applied\|Following migration" || true)
if [ -d "$DOSSIER_SAUV" ] && [ "$TABLES" -gt 0 ]; then
  FICHIER="$DOSSIER_SAUV/crm-$(date -u +%Y%m%d-%H%M%S).dump"
  # umask 077 : la sauvegarde contient des données clients → lisible par root seulement.
  if (umask 077; pg_dump -Fc --no-owner --exclude-table-data='"AdresseRef"' --exclude-table-data='"PermisVille"' "$URL_PG" > "$FICHIER.partiel") 2>/tmp/pgdump.log && [ -s "$FICHIER.partiel" ]; then
    mv "$FICHIER.partiel" "$FICHIER"
    echo "✓ Sauvegarde avant démarrage : $(basename "$FICHIER") ($(du -h "$FICHIER" | cut -f1))"
    ls -1t "$DOSSIER_SAUV"/crm-*.dump 2>/dev/null | tail -n +$((GARDER_SAUV + 1)) | xargs -r rm -f
  else
    rm -f "$FICHIER.partiel"
    if [ "$EN_ATTENTE" -gt 0 ]; then
      echo "✗ ARRÊT : sauvegarde impossible alors que des migrations sont en attente — rien n'a été appliqué."
      cat /tmp/pgdump.log
      exit 1
    fi
    echo "⚠ Sauvegarde de démarrage impossible (aucune migration en attente : on continue)."
    cat /tmp/pgdump.log
  fi
else
  echo "⚠ Pas de dossier $DOSSIER_SAUV monté : sauvegarde de démarrage sautée."
fi

echo "→ Migrations…"
if ! prisma migrate deploy >/tmp/migrate.log 2>&1; then
  echo "✗ ARRÊT : une migration a échoué. Dernière sauvegarde dans backups/demarrage/."
  cat /tmp/migrate.log
  exit 1
fi
grep -E "applied|No pending|appliqu" /tmp/migrate.log | sed 's/^/  /' || true

# Contrôle d'écart : le code de l'image attend exactement ce schéma.
prisma migrate diff --from-url "$DATABASE_URL" --to-schema-datamodel prisma/schema.prisma --script >/tmp/ecart.sql 2>/tmp/ecart.log || {
  echo "✗ Contrôle d'écart impossible :"; cat /tmp/ecart.log; exit 1; }
if grep -qvE "^[[:space:]]*(--.*)?$" /tmp/ecart.sql; then
  echo "✗ ARRÊT : schema.prisma de cette image ne correspond pas à la base APRÈS migrations."
  echo "  Cause probable : schéma modifié sans migration. Créer la migration :"
  echo "    scripts/nouvelle-migration.sh <nom>   puis reconstruire l'image."
  echo "  (Retour en arrière vers une image plus ancienne : restaurer la sauvegarde de la même époque.)"
  echo "  Écart :"
  grep -vE "^[[:space:]]*(--.*)?$" /tmp/ecart.sql | sed 's/^/    /' | head -40
  exit 1
fi
echo "✓ Schéma à jour (migrations versionnées)."

echo "→ Seed initial (idempotent)…"
tsx prisma/seed.ts || echo "  seed ignoré (déjà initialisé ou non bloquant)."

# Téléversements : volume créé quand l'app tournait en root → on le (re)donne à « node ».
if [ "$(id -u)" = "0" ]; then
  find /app/uploads ! -user node -exec chown node:node {} + 2>/dev/null || true
  echo "→ Démarrage de l'application (utilisateur node)."
  exec su-exec node "$@"
fi
echo "→ Démarrage de l'application."
exec "$@"
