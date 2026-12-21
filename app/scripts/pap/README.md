# Imports des référentiels publics du porte-à-porte (plan 18, chantier A)

Tables de la **plateforme** (sans organisation, sans RLS) : `AdresseRef`, `PermisVille`, `ReglementMunicipal`,
`ImportReferentiel`. Lecture par l'application : `src/lib/pap/referentiels/adresses.ts`.
**Aucun nom de propriétaire** n'est lu ni stocké (les données ouvertes n'en ont pas ; les scripts lisent une liste blanche de champs).

| Script | Source (CC-BY 4.0) | Fréquence | Durée mesurée (2026-11-21) |
|---|---|---|---|
| `import-rqa.ts` | RQA du MRNF : `https://diffusion.mern.gouv.qc.ca/diffusion/RGQ/Vectoriel/Theme/Local/RQA/CSV/RQA_CSV.zip` (818 Mo, 3,2 Go décompressé, 5,36 M lignes) | **mensuelle** (le MRNF publie vers le 1er du mois) | ~6 min 20 (premier import), téléchargement en plus |
| `import-role.ts` | Rôles du MAMH : index `https://donneesouvertes.affmunqc.net/role/indexRole2026.csv` → `RL<code>_2026.xml` | **annuelle** (index de l'année ; changer `URL_INDEX_ROLE_ANNUEL` chaque janvier) + **trimestrielle** (`--trimestriel` : `https://www.mamh.gouv.qc.ca/role/indexRole.csv`, fichiers `RM<code>.xml`) | ~1 min 10 à 2 min (17 villes, Québec = 273 Mo) |
| `import-permis.ts` | Permis délivrés, Ville de Québec (Données Québec) `vdq-permis.csv` | **hebdomadaire** (mis à jour le week-end) | quelques secondes |
| `semer-reglements.ts` | `src/lib/pap/referentiels/reglements.ts` | une fois, puis après une modification de la liste | < 1 s |

Ordre : `import-rqa` AVANT `import-role` (le rôle se joint aux adresses par matricule, puis par adresse).

## Commandes

En production (après fusion et reconstruction de l'image `crm-outils:latest`) :

```sh
scripts/crm-script.sh app/scripts/pap/import-rqa.ts --cache=/pap-cache
scripts/crm-script.sh app/scripts/pap/import-role.ts --cache=/pap-cache
scripts/crm-script.sh app/scripts/pap/import-role.ts --trimestriel --cache=/pap-cache
scripts/crm-script.sh app/scripts/pap/import-permis.ts --cache=/pap-cache
scripts/crm-script.sh app/scripts/pap/semer-reglements.ts
```

`crm-script.sh` ne monte que le volume des téléversements (`crm_crm_uploads` sur `/app/uploads`) : sans `--cache` dans ce
volume, le cache est dans `/tmp` du conteneur et le RQA (818 Mo) est retéléchargé à chaque fois. **À trancher par l'admin** : le
cache occupe ~1,5 Go (RQA 818 Mo + extrait 150 Mo + XML des rôles 450 Mo) ; vérifier que ce volume n'est pas copié vers S3
ou sauvegardé, sinon prévoir un montage dédié (ex. `$HOME/pap-cache`) dans `crm-script.sh`. Le cache évite de retélécharger un fichier dont l'ETag et la
date n'ont pas changé.

Avant la fusion (code du worktree, base nommée, jamais `crm`) :

```sh
app/scripts/pap/essai-local.sh crm_pap_<x> import-rqa.ts --fichier=/cache/rqa/RQA_CSV.zip
```

### Options communes
- `--db-url=postgresql://…` : base visée (sinon `DATABASE_URL`).
- `--essai` : tout est lu et compté, **rien n'est écrit** (ni journal).
- `--cache=<dossier>` (ou `PAP_CACHE`) ; `--fichier=<chemin>` : fichier local au lieu du téléchargement.
- `--reessais=4 --attente-ms=30000` : réessais du téléchargement (30 s, 1, 2, 4 min), reprise par `Range`.
- `--alerter` : texto à l'admin (`alerterBug`, une fois par 6 h par problème) en cas de refus ou d'échec. **Seulement dans le cron.**
- `import-rqa` : `--forcer` passe outre le contrôle de volume.
- `import-role` : `--villes=23027,25213` (codes MAMH), `--trimestriel`.

### Codes de sortie
- `0` : OK.
- `1` : échec, ou **refus** de l'import RQA (volume qui varie de plus de 5 % depuis le dernier import OK, ou ville du territoire sans adresse). Rien n'est modifié ; journal `ImportReferentiel` à `REFUSE`.
- `75` : serveur injoignable après les réessais (coupure du MRNF annoncée du 25 au 30 nov. 2026) : **réessayer plus tard** ; le cron ci-dessous relance le lendemain.

## Cron (POSÉ sur l'hôte le 2026-11-21, avec `cd <dossier du dépôt> &&` devant chaque ligne)

Heure de l'hôte. Le RQA est relancé chaque jour du 2 au 9 du mois tant qu'il n'a pas réussi : le script s'arrête tout de suite
si le fichier du MRNF n'a pas changé depuis le dernier téléchargement (ETag) et qu'un import OK existe déjà pour ce fichier.

```cron
# Porte-à-porte : référentiels publics (plan 18). Journal dans $HOME/crm-pap-imports.log.
30 3 2-9 * *  scripts/crm-script.sh app/scripts/pap/import-rqa.ts --cache=/pap-cache --alerter >> $HOME/crm-pap-imports.log 2>&1
30 4 10 1,4,7,10 * scripts/crm-script.sh app/scripts/pap/import-role.ts --trimestriel --cache=/pap-cache --alerter >> $HOME/crm-pap-imports.log 2>&1
30 4 15 4 *   scripts/crm-script.sh app/scripts/pap/import-role.ts --cache=/pap-cache --alerter >> $HOME/crm-pap-imports.log 2>&1
15 5 * * 1    scripts/crm-script.sh app/scripts/pap/import-permis.ts --cache=/pap-cache --alerter >> $HOME/crm-pap-imports.log 2>&1
```

- Rôle annuel : les fichiers 2026 sont datés du 9 avril 2026 → passe en avril. Changer l'année dans `URL_INDEX_ROLE_ANNUEL` (`role.ts`) au début de chaque année.
- Le chemin de `crm-script.sh` est relatif au dossier courant de cron : ajouter `cd <dossier du dépôt> &&` devant chaque ligne.
- Ne pas faire tourner deux imports en même temps.

## Contrôles et limites connues
- **Volume** (RQA) : refus si le nombre d'adresses retenues varie de plus de 5 % depuis le dernier import OK.
- **Filtre RQA** : codes de `territoire.ts` ; catégories RESI, VILL, SACO, et COMM/SERV d'au moins 2 unités (« mixte » : le RQA
  n'a pas de catégorie MIXTE) ; état « Certifiée » seulement ; « Détruite » ou `date_fin` passée = retirée (supprimée d'AdresseRef ;
  `Porte` n'a pas de clé étrangère vers AdresseRef et garde sa position).
- **idBatiment** : `M:` + 10 premiers chiffres du matricule (le matricule complet sépare chaque condo), sinon clé d'adresse ;
  les logements sans matricule prennent le bâtiment de leurs voisins de porte. Une adresse déjà harmonisée garde son `M:` si son voisin disparaît.
- **Rôle** : joint par matricule (chiffre autovérificateur absent des fichiers de Lévis et des MRC = « 0 », comme dans le RQA), puis
  par adresse (numéro + nom de voie) pour les adresses sans matricule ; plusieurs unités possibles = valeurs communes seulement.
  Logements restants : données du bâtiment, en remplissant les champs vides seulement (ces valeurs ne sont pas rafraîchies ensuite).
  L'année de construction n'existe au rôle que s'il y a un seul bâtiment principal : les grands complexes n'en ont pas.
- Attribution à afficher sur la carte : constantes `ATTRIBUTION_RQA`, `ATTRIBUTION_ROLE`, `ATTRIBUTION_PERMIS`.
- Sauvegardes : ces tables (≈ 500 000 lignes) devraient être exclues du pg_dump de démarrage (plan 18, T-G) — à faire par l'intégrateur.
