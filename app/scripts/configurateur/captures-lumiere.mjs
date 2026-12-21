// Captures AVANT / APRÈS du volet lumière + géométrie (et un style de portes par image).
// Usage : node scripts/configurateur/captures-lumiere.mjs <sortie>
import { build } from "esbuild";
import { createRequire } from "node:module";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
const ici = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(ici, "../../public");
const sortie = path.resolve(process.argv[2]);
const seulement = process.argv[3] ?? "tout";
fs.mkdirSync(sortie, { recursive: true });
const { chromium } = createRequire(import.meta.url)("playwright");
const r = await build({ entryPoints: [path.join(ici, "demo-lumiere.ts")], bundle: true, write: false, format: "iife", logLevel: "error" });
const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body{margin:0}#v3d{position:relative;width:1100px;height:720px}</style></head><body><div id="v3d"></div><script>${r.outputFiles[0].text}</script></body></html>`;
// petit serveur statique : /demo.html + app/public (pour /3d/…)
const types = { ".html": "text/html", ".jpg": "image/jpeg", ".png": "image/png", ".hdr": "application/octet-stream", ".ktx2": "application/octet-stream", ".glb": "model/gltf-binary" };
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (u === "/demo.html") { res.writeHead(200, { "content-type": "text/html" }); res.end(html); return; }
  const f = path.join(publicDir, path.normalize(u));
  if (!f.startsWith(publicDir) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": types[path.extname(f)] ?? "application/octet-stream" });
  fs.createReadStream(f).pipe(res);
});
await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
const port = srv.address().port;
const nav = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const p = await nav.newPage({ viewport: { width: 1100, height: 720 } });
const err = []; p.on("pageerror", (e) => err.push(String(e))); p.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") err.push(m.text()); });
await p.goto(`http://127.0.0.1:${port}/demo.html`);
await p.waitForFunction(() => window.demo, null, { timeout: 60000 });
const etape = async (nom, f, arg) => { await p.evaluate(f, arg); await p.waitForTimeout(900); await p.evaluate(() => window.demo.moteur.rendre()); await p.locator("#v3d canvas").first().screenshot({ path: path.join(sortie, `${nom}.png`) }); };
const proche = { id: "p", titre: "p", cible: [150, 20, 40], distance: 120, theta: 0.15, phi: 1.25, murs: "plein" };
const fenetre = { id: "f", titre: "f", cible: [147, 20, 55], distance: 170, theta: 0.35, phi: 1.3, murs: "plein" };
const serie = async (pref) => {
  await etape(`${pref}-1-cuisine-jour`, () => { const m = window.demo.moteur; m.setAmbiance("jour"); m.setVue("cuisine", { anime: false }); });
  await etape(`${pref}-2-cuisine-soir`, () => { window.demo.moteur.setAmbiance("soir"); });
  await etape(`${pref}-3b-frigo-soir`, () => { const m = window.demo.moteur; m.setVue("frigo", { anime: false }); });
  await etape(`${pref}-3c-del-soir`, (v) => { window.demo.moteur.setVue(v, { anime: false }); }, { id: "d", titre: "d", cible: [188, 16, 44], distance: 95, theta: -1.15, phi: 1.2, murs: "plein" });
  await etape(`${pref}-3-frigo-jour`, () => { const m = window.demo.moteur; m.setAmbiance("jour"); m.setVue("frigo", { anime: false }); });
  await etape(`${pref}-4-portes-proche`, (v) => { window.demo.moteur.setVue(v, { anime: false }); }, proche);
  await etape(`${pref}-5-fenetre`, (v) => { window.demo.moteur.setVue(v, { anime: false }); }, fenetre);
  await etape(`${pref}-6-ensemble-auto`, () => { const m = window.demo.moteur; m.setMurs("auto"); m.setVue({ id: "x", titre: "x", cible: [100, 150, 10], distance: 420, theta: 2.6, phi: 1.05, murs: "auto" }, { anime: false }); });
  await p.evaluate(() => { const m = window.demo.moteur; m.setMurs("plein"); m.setVue("cuisine", { anime: false }); });
};
const perf = {};
if (seulement !== "styles") {
  await serie("avant");
  perf.avant = await p.evaluate(() => window.demo.mesurer());
}
await p.evaluate(() => window.demo.activerApres());
await p.waitForTimeout(1500);
if (seulement !== "styles") {
  await serie("apres");
  perf.apres = await p.evaluate(() => window.demo.mesurer());
}
if (seulement !== "avant-apres") {
  const tresProche = { id: "tp", titre: "tp", cible: [125, 22, 24], distance: 70, theta: 0.25, phi: 0.85, murs: "plein" };
  await p.evaluate(() => window.demo.moteur.setChoix({ finis: { armoiresBas: "grege" } }, { fondu: false }));
  for (const s of ["shaker", "shakerMince", "plat", "rainure", "traditionnel"]) {
    await etape(`style-${s}`, (st) => { const d = window.demo; d.moteur.setAmbiance("jour"); d.setStyle(st); d.moteur.setVue("frigo", { anime: false }); }, s);
    await etape(`style-${s}-proche`, (v) => { window.demo.moteur.setVue(v, { anime: false }); }, tresProche);
  }
  perf.styleTraditionnel = await p.evaluate(() => window.demo.mesurer());
}
await nav.close();
srv.close();
fs.writeFileSync(path.join(sortie, "perf.json"), JSON.stringify(perf, null, 2));
console.log(JSON.stringify(perf, null, 2));
console.log(err.length ? "ERREURS:\n" + [...new Set(err)].join("\n") : "aucune erreur");
