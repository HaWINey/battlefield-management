# Tuiles de la carte porte-à-porte (plan 18, T1.5, chantier B)

Le fond de carte est un extrait **PMTiles** du build quotidien de Protomaps (OpenStreetMap), hébergé sur place :
aucune clé, aucun coût, rien ne sort du serveur.

| Fichier (hors git) | Contenu |
|---|---|
| `<dépôt>/tuiles/region.pmtiles` | Région de Québec, boîte -71.75,46.55 → -70.85,47.20, zoom 0 à 15 (≈ 28 Mo) |
| `<dépôt>/tuiles/polices/` | Glyphes Noto Sans Regular, Medium, Italic (≈ 14 Mo, licence OFL) |
| `<dépôt>/tuiles/SOURCE.txt` | Build, boîte, versions et date de la dernière extraction |

Mettre à jour (par exemple chaque trimestre) :

```bash
app/scripts/pap/tuiles-extraire.sh            # build le plus récent
app/scripts/pap/tuiles-extraire.sh 20261120   # build précis
```

Le remplacement est atomique ; le CRM n'a pas à redémarrer.

Le CRM sert ces fichiers par `/api/pap/tuiles/region.pmtiles` (requêtes Range) et
`/api/pap/tuiles/polices/<police>/<a>-<b>.pbf`, depuis `PAP_TUILES_DIR` (défaut `/tuiles`).
Volume à monter dans le service `crm-app` du `docker-compose.yml` : `<dépôt>/tuiles:/tuiles:ro`.

Attribution affichée sur la carte : © OpenStreetMap, Protomaps, et « Adresses : RQA, MRNF (CC-BY 4.0) ».
