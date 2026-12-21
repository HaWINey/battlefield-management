// Captures finales du chantier « réalisme » : moteur de cet arbre (APRÈS) et, au besoin, moteur d'un autre arbre (AVANT,
// ex. le dossier app de main), mêmes vues sur la scène Démo. Fichiers /3d servis par un petit serveur statique.
// Usage : node scripts/configurateur/captures-realisme.mjs <sortie> [<racine app AVANT>]
// Sortie : apres-*.png (et avant-*.png si une racine AVANT est donnée), erreurs de la page et durées dans resume.json.
import { build } from "esbuild";
import { createRequire } from "node:module";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ici = path.dirname(fileURLToPath(import.meta.url));
const appIci = path.resolve(ici, "../..");
const sortie = path.resolve(process.argv[2] ?? "captures-realisme");
const appAvant = process.argv[3] ? path.resolve(process.argv[3]) : null;
fs.mkdirSync(sortie, { recursive: true });
const { chromium } = createRequire(import.meta.url)("playwright");

/** Banc : scène Démo (styles du réalisme offerts si le schéma les connaît), moteur exposé dans window.demo. */
async function paquet(app, avecStyles) {
  const lib = path.join(app, "src/lib/configurateur-3d");
  const contents = `
    import demoCuisine from ${JSON.stringify(path.join(lib, "fixtures/demo-cuisine.json"))};
    import { MoteurConfigurateur } from ${JSON.stringify(path.join(lib, "rendu/moteur"))};
    import { CATALOGUE_PILOTE } from ${JSON.stringify(path.join(lib, "materials/catalogue"))};
    import { configSceneSchema } from ${JSON.stringify(path.join(lib, "scene/schema"))};
    const s = JSON.parse(JSON.stringify(demoCuisine));
    ${avecStyles ? `s.styles = { formePoignees: { defaut: "barre" }, styleArmoires: { defaut: "shaker" }, poseDosseret: { defaut: "origine" }, posePlancher: { defaut: "origine" } };` : ""}
    const simple = location.hash === "#simple";
    const moteur = new MoteurConfigurateur(document.getElementById("v3d"), { catalogue: CATALOGUE_PILOTE, pixelRatioMax: 1, realiste: !simple });
    moteur.setScene(configSceneSchema.parse(s));
    window.demo = { moteur, pret: (ms) => (moteur.pret ? moteur.pret(ms) : new Promise((r) => setTimeout(r, 1500))) };
  `;
  const r = await build({ stdin: { contents, resolveDir: app, loader: "ts" }, bundle: true, write: false, format: "iife", logLevel: "error", nodePaths: [path.join(app, "node_modules")] });
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body{margin:0}#v3d{position:relative;width:1100px;height:720px}</style></head><body><div id="v3d"></div><script>${r.outputFiles[0].text}</script></body></html>`;
}

const pages = { "/apres.html": await paquet(appIci, true) };
if (appAvant) pages["/avant.html"] = await paquet(appAvant, false);
const publicDir = path.join(appIci, "public");
const types = { ".html": "text/html", ".jpg": "image/jpeg", ".png": "image/png", ".hdr": "application/octet-stream", ".glb": "model/gltf-binary", ".json": "application/json" };
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (pages[u]) { res.writeHead(200, { "content-type": "text/html" }); res.end(pages[u]); return; }
  const f = path.join(publicDir, path.normalize(u));
  if (!f.startsWith(publicDir) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": types[path.extname(f)] ?? "application/octet-stream" });
  fs.createReadStream(f).pipe(res);
});
await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
const port = srv.address().port;
const nav = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const resume = { erreurs: {}, durees: {} };

const V = {
  ilot: { id: "i", titre: "i", cible: [105, 80, 34], distance: 230, theta: 0.35, phi: 1.2, murs: "plein" },
  dosseret: { id: "d", titre: "d", cible: [150, 2, 45], distance: 85, theta: 0.12, phi: 1.38, murs: "plein" },
  portes: { id: "p", titre: "p", cible: [150, 20, 40], distance: 120, theta: 0.15, phi: 1.25, murs: "plein" },
  plancher: { id: "pl", titre: "pl", cible: [110, 130, 0], distance: 210, theta: 0.4, phi: 0.8, murs: "plein" },
  ensemble: { id: "x", titre: "x", cible: [100, 150, 10], distance: 420, theta: 2.6, phi: 1.05, murs: "auto" },
};

async function serie(nom, hash, apres) {
  const p = await nav.newPage({ viewport: { width: 1100, height: 720 } });
  const err = [];
  p.on("pageerror", (e) => err.push(String(e)));
  p.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") err.push(m.text()); });
  const t0 = Date.now();
  await p.goto(`http://127.0.0.1:${port}/${nom}.html${hash}`);
  await p.waitForFunction(() => window.demo, null, { timeout: 120000 });
  await p.evaluate(() => window.demo.pret(30000));
  resume.durees[`${nom}${hash}`] = Date.now() - t0;
  const etape = async (fichier, f, arg) => {
    await p.evaluate(f, arg);
    await p.evaluate(() => window.demo.pret(20000));
    await p.waitForTimeout(400);
    await p.evaluate(() => window.demo.moteur.rendre());
    await p.locator("#v3d canvas").first().screenshot({ path: path.join(sortie, `${nom}-${fichier}.png`) });
  };
  if (hash === "#simple") {
    await etape("simple-cuisine", () => window.demo.moteur.setVue("cuisine", { anime: false }));
    await etape("simple-frigo", () => window.demo.moteur.setVue("frigo", { anime: false }));
  } else {
    await etape("1-cuisine-jour", () => { const m = window.demo.moteur; m.setAmbiance("jour"); m.setVue("cuisine", { anime: false }); });
    await etape("2-cuisine-soir", () => window.demo.moteur.setAmbiance("soir"));
    await etape("3-frigo", () => { const m = window.demo.moteur; m.setAmbiance("jour"); m.setVue("frigo", { anime: false }); });
    await etape("4-ilot", (v) => window.demo.moteur.setVue(v, { anime: false }), V.ilot);
    await etape("5-ensemble-auto", (v) => { const m = window.demo.moteur; m.setMurs("auto"); m.setVue(v, { anime: false }); }, V.ensemble);
    await etape("6-dosseret", (v) => { const m = window.demo.moteur; m.setMurs("plein"); m.setVue(v, { anime: false }); }, V.dosseret);
    await etape("7-sam", () => window.demo.moteur.setVue("sam", { anime: false }));
    if (apres) {
      await p.evaluate(() => window.demo.moteur.setChoix({ finis: { armoiresBas: "grege" } }, { fondu: false }));
      for (const st of ["shaker", "shakerMince", "plat", "rainure", "traditionnel"]) {
        await etape(`porte-${st}`, ([v, s]) => { const m = window.demo.moteur; m.setChoix({ styles: { styleArmoires: s } }, { fondu: false }); m.setVue(v, { anime: false }); }, [V.portes, st]);
      }
      await p.evaluate(() => window.demo.moteur.setChoix({ finis: { armoiresBas: "noir", dosseret: "zellige-sauge" }, styles: { styleArmoires: "shaker" } }, { fondu: false }));
      for (const po of ["origine", "demi", "chevrons", "diagonale"]) {
        await etape(`dosseret-${po}`, ([v, s]) => { const m = window.demo.moteur; m.setChoix({ styles: { poseDosseret: s } }, { fondu: false }); m.setVue(v, { anime: false }); }, [V.dosseret, po]);
      }
      for (const po of ["origine", "chevrons", "pointHongrie"]) {
        await etape(`plancher-${po}`, ([v, s]) => { const m = window.demo.moteur; m.setChoix({ styles: { posePlancher: s } }, { fondu: false }); m.setVue(v, { anime: false }); }, [V.plancher, po]);
      }
    } else {
      await etape("plancher-origine", (v) => window.demo.moteur.setVue(v, { anime: false }), V.plancher);
      await p.evaluate(() => window.demo.moteur.setChoix({ finis: { armoiresBas: "grege" } }, { fondu: false }));
      await etape("porte-shaker", (v) => window.demo.moteur.setVue(v, { anime: false }), V.portes);
    }
  }
  resume.erreurs[`${nom}${hash}`] = [...new Set(err)];
  await p.close();
}

await serie("apres", "", true);
await serie("apres", "#simple", false);
if (appAvant) { await serie("avant", "", false); await serie("avant", "#simple", false); }
await nav.close();
srv.close();
fs.writeFileSync(path.join(sortie, "resume.json"), JSON.stringify(resume, null, 2));
console.log(JSON.stringify(resume, null, 2));
