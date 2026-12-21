#!/bin/bash
# Construit l'image du CRM DEPUIS UN COMMIT git — jamais depuis le disque.
#
#   scripts/construire-image.sh <commit|branche> <étiquette> [--target <étape>]
#   ex. scripts/construire-image.sh main crm-crm-app:candidat-ma-passe
#       scripts/construire-image.sh main crm-outils:latest --target build
#
# Pourquoi (2026-11-06) : 85 fichiers non commités (montée Next 15 / React 19 inachevée) dormaient
# dans le dépôt ; un simple « docker compose build crm-app » les aurait mis en production.
# Ce script REFUSE donc :
#   - un arbre de travail sale (fichier modifié, ajouté ou non suivi) ;
#   - une référence qui n'est pas un commit.
# Il passe l'archive du commit (« git archive ») à docker build sur l'entrée standard : ce qui est
# construit est EXACTEMENT le commit, quoi qu'il y ait sur le disque. L'image porte l'étiquette
# org.opencontainers.image.revision=<sha> (à vérifier avant une bascule).
# Le crochet scripts/garde-verrou-hook.py refuse « docker compose build crm-app » et
# « docker build » depuis le dépôt pour forcer le passage par ce script.
set -euo pipefail
RACINE="$(cd "$(dirname "$0")/.." && pwd)"
# Verrou facultatif « un seul travail lourd à la fois » : scripts/lourd.sh s'il existe (non livré).
[ -n "${VERROU_LOURD_TENU:-}" ] || [ ! -x "$RACINE/scripts/lourd.sh" ] || exec "$RACINE/scripts/lourd.sh" "$(readlink -f "$0")" "$@"
DEPOT="${DEPOT:-$RACINE}"   # surchargeable pour les essais sur une copie du dépôt

refus() {
  echo "✗ CONSTRUCTION REFUSÉE : $1" >&2
  shift
  for l in "$@"; do echo "  → $l" >&2; done
  exit 1
}

[ $# -ge 2 ] || refus "il manque des arguments." \
  "usage : scripts/construire-image.sh <commit|branche> <étiquette> [--target <étape>]"
REF="$1"; ETIQ="$2"; shift 2
CIBLE=()
if [ $# -gt 0 ]; then
  [ "$1" = "--target" ] && [ $# -eq 2 ] || refus "option inconnue : $*" "seule option permise : --target <étape>"
  CIBLE=(--target "$2")
fi

git -C "$DEPOT" rev-parse --git-dir >/dev/null 2>&1 || refus "$DEPOT n'est pas un dépôt git."

SALE="$(git -C "$DEPOT" status --porcelain --untracked-files=all)"
if [ -n "$SALE" ]; then
  NB="$(printf '%s\n' "$SALE" | wc -l)"
  refus "l'arbre de travail de $DEPOT n'est pas propre ($NB fichier(s) modifié(s) ou non suivi(s))." \
    "Des changements non commités pourraient partir en production sans que personne ne les ait relus." \
    "Si ce travail est le tien : commite-le (git add … && git commit)." \
    "Si ce n'est PAS ton travail : ne le jette pas — mets-le sur une branche :" \
    "    git checkout -b chantier/<nom> && git add -A && git commit -m '…' && git checkout main" \
    "Liste : git -C $DEPOT status --short" \
    "$(printf '%s\n' "$SALE" | head -5 | sed 's/^/  /')"
fi

SHA="$(git -C "$DEPOT" rev-parse --verify --quiet "${REF}^{commit}")" \
  || refus "« $REF » n'est pas un commit ni une branche connue." \
     "On ne construit QUE depuis un commit. Liste des branches : git -C $DEPOT branch -a"

# Le contexte de construction est l'ARCHIVE du commit, passée sur l'entrée standard :
# aucun fichier du disque n'est lu, aucun dossier temporaire à effacer.
echo "→ construction de $ETIQ depuis le commit ${SHA:0:12} ($(git -C "$DEPOT" log -1 --format=%s "$SHA" | cut -c1-80))"
git -C "$DEPOT" archive --format=tar "$SHA" | docker build -q "${CIBLE[@]}" \
  --label "org.opencontainers.image.revision=$SHA" \
  --label "org.opencontainers.image.source=$DEPOT" \
  -t "$ETIQ" -
echo "✓ $ETIQ = $(docker images --format '{{.ID}}' "$ETIQ" | head -1) — commit ${SHA:0:12}"
