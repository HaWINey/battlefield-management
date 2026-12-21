#!/usr/bin/env bash
# Porte-à-porte, carte : extrait les tuiles de la région de Québec (plan 18, choix T-B, ticket T1.5, chantier B).
#
# Produit, dans DEST (défaut <dépôt>/tuiles, hors git) :
#   region.pmtiles  — extrait du fond de carte Protomaps (OpenStreetMap), zoom 0 à 15 ;
#   polices/        — glyphes Noto Sans (Regular, Medium, Italic) des « basemaps-assets » de Protomaps (OFL).
# Le CRM les sert par /api/pap/tuiles/… (volume docker-compose : <dépôt>/tuiles:/tuiles:ro).
#
# Usage : app/scripts/pap/tuiles-extraire.sh [AAAAMMJJ]   (sans argument : le build Protomaps le plus récent)
# Variables : DEST, BBOX, MAXZOOM, PMTILES_VERSION, ASSETS_COMMIT.
# Le remplacement est atomique (fichier temporaire puis mv) : le CRM peut tourner pendant l'extraction ;
# le client pmtiles voit le nouvel ETag et relit l'archive.
set -euo pipefail

DEST="${DEST:-$(cd "$(dirname "$0")/../../.." && pwd)/tuiles}"
# Québec, Lévis, Saint-Augustin, Stoneham, Lac-Beauport, Boischatel, Valcartier, Fossambault (ouest,sud,est,nord)
BBOX="${BBOX:--71.75,46.55,-70.85,47.20}"
MAXZOOM="${MAXZOOM:-15}"
PMTILES_VERSION="${PMTILES_VERSION:-1.31.2}"
# Commit des basemaps-assets utilisé le 2026-11-21 (polices compatibles avec @protomaps/basemaps 5.x).
ASSETS_COMMIT="${ASSETS_COMMIT:-028c18f713baecad011301ff7a69acc39bcc2ae7}"
POLICES=("Noto Sans Regular" "Noto Sans Medium" "Noto Sans Italic")

TRAVAIL="$(mktemp -d "${TMPDIR:-/tmp}/pap-tuiles.XXXXXX")"
trap 'rm -rf "$TRAVAIL"' EXIT
mkdir -p "$DEST"

# 1. Outil officiel go-pmtiles (binaire de la version épinglée).
OUTIL="$TRAVAIL/outil"
mkdir -p "$OUTIL"
curl -fsSL "https://github.com/protomaps/go-pmtiles/releases/download/v${PMTILES_VERSION}/go-pmtiles_${PMTILES_VERSION}_Linux_x86_64.tar.gz" \
  | tar xz -C "$OUTIL" pmtiles
PMTILES="$OUTIL/pmtiles"
"$PMTILES" version

# 2. Build Protomaps : celui demandé, sinon le plus récent de la liste publique.
BUILD="${1:-}"
if [[ -z "$BUILD" ]]; then
  BUILD="$(curl -fsSL https://build-metadata.protomaps.dev/builds.json \
    | python3 -I -c 'import json,sys; print(sorted(b["key"] for b in json.load(sys.stdin))[-1].removesuffix(".pmtiles"))')"
fi
[[ "$BUILD" =~ ^[0-9]{8}$ ]] || { echo "Build invalide : $BUILD" >&2; exit 1; }
SOURCE="https://build.protomaps.com/${BUILD}.pmtiles"
echo "Source : $SOURCE  bbox=$BBOX  maxzoom=$MAXZOOM"

# 3. Extraction (requêtes HTTP Range sur l'archive mondiale : seuls ~30 Mo sont téléchargés).
"$PMTILES" extract "$SOURCE" "$TRAVAIL/region.pmtiles" --bbox="$BBOX" --maxzoom="$MAXZOOM"
"$PMTILES" verify "$TRAVAIL/region.pmtiles"
"$PMTILES" show "$TRAVAIL/region.pmtiles" | sed -n "1,12p"

# 4. Polices (clone partiel, seulement les trois polices utilisées par le style).
git clone -q --depth 1 --filter=blob:none --sparse https://github.com/protomaps/basemaps-assets.git "$TRAVAIL/assets"
git -C "$TRAVAIL/assets" fetch -q --depth 1 origin "$ASSETS_COMMIT" && git -C "$TRAVAIL/assets" checkout -q "$ASSETS_COMMIT"
git -C "$TRAVAIL/assets" sparse-checkout set "${POLICES[@]/#/fonts/}"
mkdir -p "$TRAVAIL/polices"
for p in "${POLICES[@]}"; do cp -r "$TRAVAIL/assets/fonts/$p" "$TRAVAIL/polices/"; done
cp "$TRAVAIL/assets/fonts/OFL.txt" "$TRAVAIL/polices/" 2>/dev/null || true

# 5. Remplacement atomique.
cp "$TRAVAIL/region.pmtiles" "$DEST/.region.pmtiles.nouveau"
mv -f "$DEST/.region.pmtiles.nouveau" "$DEST/region.pmtiles"
rm -rf "$DEST/.polices.nouveau"
cp -r "$TRAVAIL/polices" "$DEST/.polices.nouveau"
rm -rf "$DEST/.polices.ancien"
[[ -d "$DEST/polices" ]] && mv "$DEST/polices" "$DEST/.polices.ancien"
mv "$DEST/.polices.nouveau" "$DEST/polices"
rm -rf "$DEST/.polices.ancien"
printf '%s\n' "build=$BUILD" "bbox=$BBOX" "maxzoom=$MAXZOOM" "pmtiles=$PMTILES_VERSION" "assets=$ASSETS_COMMIT" "date=$(date -Iseconds)" > "$DEST/SOURCE.txt"

du -sh "$DEST/region.pmtiles" "$DEST/polices"
echo "Terminé : $DEST"
