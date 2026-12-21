# Démo de `<CartePap>` hors application (plan 18, T1.5, chantier B)

Page statique pour vérifier le composant carte sans le CRM (jamais livrée en prod, pas une page de l'app).

```bash
NM=/chemin/vers/un/node_modules   # react 18, react-dom, maplibre-gl, pmtiles, @protomaps/basemaps, @turf/*, esbuild
node build.mjs "$NM" /tmp/demo-carte                  # paquet demo.js + demo.css
node serveur.mjs /tmp/demo-carte <dépôt>/tuiles   # http://127.0.0.1:8790/?n=5000&zoom=14&soleil=1&seuil=2000
```

Essais (image Docker `mcr.microsoft.com/playwright:v1.55.0-jammy`, `--network host`) :
- `essai-playwright.mjs` : WebKit iPhone 15 et iPad, captures, toucher, groupe → zoom, appui long, dessin, main levée ;
- `essai-gpu.mjs` : images par seconde avec la carte graphique du serveur (`--device /dev/dri`).

Paramètres de l'adresse : `n` (épingles synthétiques), `zoom`, `soleil=1`, `dessin=1`, `seuil` (regroupement).
