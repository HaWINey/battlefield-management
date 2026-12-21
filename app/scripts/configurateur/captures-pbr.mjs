// Captures AVANT / APRÈS du volet « matériaux PBR » + planche des motifs de pose.
// Usage : node scripts/configurateur/captures-pbr.mjs <sortie>
// Petit serveur http local : la page et /3d/… (public) ont la même origine (WebGL refuse les images file://).
import { build } from "esbuild";
import { createRequire } from "node:module";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
const ici = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(ici, "../../public");
const sortie = path.resolve(process.argv[2] ?? "captures-pbr");
fs.mkdirSync(sortie, { recursive: true });
const { chromium } = createRequire(import.meta.url)("playwright");
const r = await build({ entryPoints: [path.join(ici, "demo-pbr-entree.ts")], bundle: true, write: false, format: "iife", logLevel: "error" });
const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body{margin:0}#v3d{position:relative;width:1100px;height:720px}</style></head><body><div id="v3d"></div><script>${r.outputFiles[0].text}</script></body></html>`;
const types = { ".jpg": "image/jpeg", ".png": "image/png", ".json": "application/json" };
const serveur = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (u === "/" || u === "/demo.html") { res.writeHead(200, { "content-type": "text/html" }); return res.end(html); }
  const f = path.join(publicDir, path.normalize(u).replace(/^(\.\.[/\\])+/, ""));
  if (!f.startsWith(publicDir) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": types[path.extname(f)] ?? "application/octet-stream" });
  fs.createReadStream(f).pipe(res);
});
await new Promise((ok) => serveur.listen(0, "127.0.0.1", ok));
const url = `http://127.0.0.1:${serveur.address().port}/`;
const nav = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const err = [];
const ecouter = (p) => { p.on("pageerror", (e) => err.push(String(e))); p.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") err.push(m.text()); }); };

const VUES = {
  cuisine: () => window.demo.moteur.setVue("cuisine", { anime: false }),
  frigo: () => window.demo.moteur.cadrerSur({ zone: "mur-frigo" }, { anime: false }),
  "gros-plan": () => window.demo.moteur.setVue({ id: "g", titre: "g", cible: [150, 12, 40], distance: 95, theta: 0.35, phi: 1.2, murs: "plein" }, { anime: false }),
};
const choixMotifs = { finis: { dosseret: "zellige-sauge", comptoir: "quartz-calacatta-veine", plancher: "chene-miel" } };
for (const [etat, apres] of [["avant", false], ["apres", true]]) {
  const p = await nav.newPage({ viewport: { width: 1100, height: 720 } });
  ecouter(p);
  await p.goto(url);
  await p.waitForFunction(() => window.demo, null, { timeout: 60000 });
  for (const [jeu, choix] of [["", null], ["-zellige", choixMotifs]]) {
    if (choix) await p.evaluate((c) => window.demo.moteur.setChoix(c, { fondu: false }), choix);
    if (apres) await p.evaluate(() => window.demo.appliquer());
    for (const [nom, f] of Object.entries(VUES)) {
      await p.evaluate(f);
      await p.waitForTimeout(800);
      await p.evaluate(() => window.demo.moteur.rendre());
      await p.locator("#v3d canvas").first().screenshot({ path: path.join(sortie, `${nom}${jeu}-${etat}.png`) });
    }
  }
  await p.close();
}
// planche des motifs
const p = await nav.newPage({ viewport: { width: 1500, height: 1000 } });
ecouter(p);
await p.goto(url + "#planche");
await p.waitForFunction(() => window.demo, null, { timeout: 60000 });
const titres = await p.evaluate(() => window.demo.planche(1500, 1000));
await p.locator("canvas").last().screenshot({ path: path.join(sortie, "planche-motifs.png") });
fs.writeFileSync(path.join(sortie, "planche-motifs.txt"), titres.map((t, i) => `${i + 1}. ${t}`).join("\n") + "\n");
await nav.close();
serveur.close();
console.log(err.length ? "ERREURS:\n" + [...new Set(err)].join("\n") : "aucune erreur");
