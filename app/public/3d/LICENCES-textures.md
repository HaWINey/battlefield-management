# Textures PBR du configurateur 3D — sources et licences

Toutes les sources sont sous licence **CC0 1.0** (domaine public) : usage commercial permis, sans attribution
obligatoire (mentionnées ici par courtoisie et pour la traçabilité).

Fichiers produits par `app/scripts/configurateur/preparer-textures.py` (albédo désaturé et recalé, normale OpenGL,
rugosité relative ; réglages dans `textures/manifeste.json` et `src/lib/configurateur-3d/materials/pbr.ts`).

| Dossier `textures/…` | Source | Site | Licence |
|---|---|---|---|
| `quartz/` (aussi la brillance du Calacatta, dont les veines restent dessinées) | Marble 021 (1K-JPG) | ambientCG — https://ambientcg.com/view?id=Marble021 | CC0 1.0 |
| `concrete/` | Concrete 034 (1K-JPG) | ambientCG — https://ambientcg.com/view?id=Concrete034 | CC0 1.0 |
| `platre/` (murs, peinture des armoires) | White Plaster 02 (1k) | Poly Haven — https://polyhaven.com/a/white_plaster_02 | CC0 1.0 |
| `grain/` | Oak Veneer 01 (1k) | Poly Haven — https://polyhaven.com/a/oak_veneer_01 | CC0 1.0 |
| `planks/` (assemblé : 8 rangées de 6 po) | Oak Veneer 01 (1k) | Poly Haven — https://polyhaven.com/a/oak_veneer_01 | CC0 1.0 |
| `butcher/` (assemblé : 12 lattes de 3 po) | Wood 049 (1K-JPG) | ambientCG — https://ambientcg.com/view?id=Wood049 | CC0 1.0 |

Licences : https://docs.ambientcg.com/license/ et https://polyhaven.com/license (CC0 1.0 Universal,
https://creativecommons.org/publicdomain/zero/1.0/).

Les motifs à joints (zellige, métro, chevrons, carreaux, poses du plancher de bois) ne viennent d'aucun fichier :
ils sont générés au runtime (`materials/poses.ts`).
