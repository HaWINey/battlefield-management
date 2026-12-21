// Captures « image réaliste » (path tracing) contre le rendu temps réel. Usage :
//   node scripts/configurateur/captures-photo.mjs <sortie> [echantillons] [largeur] [jour]
// three-gpu-pathtracer / three-mesh-bvh : DEPS si absents du node_modules partagé ; une seule copie de three.
// Page servie par un petit serveur http (les fichiers /3d : textures, HDRI, modèles ne se chargent pas en file://).
import { build } from "esbuild";
import { createRequire } from "node:module";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
const ici = path.dirname(fileURLToPath(import.meta.url));
const sortie = path.resolve(process.argv[2]);
const ech = Number(process.argv[3] ?? 16), larg = Number(process.argv[4] ?? 550);
const haut = Math.round(larg * 720 / 1100);
const DEPS = process.env.DEPS ?? path.resolve(ici, "../../node_modules");
fs.mkdirSync(sortie, { recursive: true });
const { chromium } = createRequire(import.meta.url)("playwright");
const r = await build({
  entryPoints: [path.join(ici, "photo-entree.ts")], bundle: true, write: false, format: "iife", logLevel: "error",
  nodePaths: [DEPS], alias: { three: path.join(DEPS, "three") }, splitting: false,
});
const js = r.outputFiles[0].text;
if ((js.match(/var REVISION = "/g) || []).length > 1) throw new Error("plusieurs copies de three dans le paquet");
fs.writeFileSync(path.join(sortie, "photo.js"), js);
fs.writeFileSync(path.join(sortie, "demo.html"), `<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body{margin:0}#v3d{position:relative;width:1100px;height:720px}</style></head><body><div id="v3d"></div><script>${js.replace(/<\/script/g, "<\\/script")}</script></body></html>`);
const publicDir = path.resolve(ici, "../../public");
const html = fs.readFileSync(path.join(sortie, "demo.html"), "utf8");
const types = { ".jpg": "image/jpeg", ".png": "image/png", ".hdr": "application/octet-stream", ".glb": "model/gltf-binary" };
const srv = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (u === "/demo.html") { res.writeHead(200, { "content-type": "text/html" }); res.end(html); return; }
  const f = path.join(publicDir, path.normalize(u));
  if (!f.startsWith(publicDir) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": types[path.extname(f)] ?? "application/octet-stream" });
  fs.createReadStream(f).pipe(res);
});
await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
const nav = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const p = await nav.newPage({ viewport: { width: 1100, height: 720 } });
const err = []; p.on("pageerror", (e) => err.push(String(e))); p.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") err.push(m.text()); });
await p.goto(`http://127.0.0.1:${srv.address().port}/demo.html`);
await p.waitForFunction(() => window.demo, null, { timeout: 60000 });
const temps = [];
const cas = async (nom, prep) => {
  await p.evaluate(prep); await p.evaluate(() => window.demo.moteur.pret(30000)); await p.waitForTimeout(500);
  await p.evaluate(() => window.demo.moteur.rendre());
  await p.locator("#v3d canvas").first().screenshot({ path: path.join(sortie, `${nom}-temps-reel.png`) });
  const res = await p.evaluate((o) => window.demo.photo(o), { largeur: larg, hauteur: haut, echantillons: ech, delaiMaxMs: 600000 });
  fs.writeFileSync(path.join(sortie, `${nom}-photo.png`), Buffer.from(res.dataUrl.split(",")[1], "base64"));
  temps.push(`${nom} : ${res.fait} échantillons ${larg}x${haut} en ${res.ms} ms, 1er échantillon (compilation + BVH) à ${res.premier} ms (${Math.round(res.taille / 1024)} Ko)`);
};
await cas("1-cuisine-jour", () => window.demo.moteur.setVue("cuisine", { anime: false }));
if (process.argv[5] !== "jour") await cas("2-cuisine-soir", () => window.demo.moteur.setAmbiance("soir"));
if (process.argv[5] !== "jour") temps.push("annulation : " + await p.evaluate(() => window.demo.annulation()));
await nav.close();
srv.close();
console.log(temps.join("\n"));
console.log(err.length ? "MESSAGES:\n" + [...new Set(err)].join("\n") : "aucune erreur");
