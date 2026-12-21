// Captures avant/après des modèles GLB (tabourets, suspensions, chaises, robinet, décor).
// Usage : node scripts/configurateur/captures-modeles.mjs <sortie>
import { build } from "esbuild";
import { createRequire } from "node:module";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
const ici = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(ici, "../../public");
const sortie = path.resolve(process.argv[2]);
fs.mkdirSync(sortie, { recursive: true });
const { chromium } = createRequire(import.meta.url)("playwright");
const r = await build({ entryPoints: [path.join(ici, "modeles-entree.ts")], bundle: true, write: false, format: "iife", logLevel: "error" });
const page = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body{margin:0}#v3d{position:relative;width:1100px;height:720px}</style></head><body><div id="v3d"></div><script>${r.outputFiles[0].text}</script></body></html>`;
// petit serveur statique : / = la page, /3d/… = public/3d
const types = { ".glb": "model/gltf-binary", ".jpg": "image/jpeg", ".webp": "image/webp", ".png": "image/png", ".hdr": "application/octet-stream" };
const serveur = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (u === "/") { res.writeHead(200, { "content-type": "text/html" }); return res.end(page); }
  const f = path.join(publicDir, path.normalize(u).replace(/^(\.\.[/\\])+/, ""));
  if (!f.startsWith(publicDir) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": types[path.extname(f)] ?? "application/octet-stream" });
  fs.createReadStream(f).pipe(res);
});
await new Promise((ok) => serveur.listen(0, "127.0.0.1", ok));
const port = serveur.address().port;
const nav = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const p = await nav.newPage({ viewport: { width: 1100, height: 720 } });
const err = []; p.on("pageerror", (e) => err.push(String(e))); p.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") err.push(m.text()); });
await p.goto(`http://127.0.0.1:${port}/`);
await p.waitForFunction(() => window.demo, null, { timeout: 60000 });
const VUES = {
  cuisine: () => window.demo.moteur.setVue("cuisine", { anime: false }),
  ensemble: () => window.demo.moteur.setVue({ id: "x", titre: "x", cible: [100, 150, 10], distance: 420, theta: 2.6, phi: 1.05, murs: "auto" }, { anime: false }),
  ilot: () => window.demo.moteur.setVue({ id: "i", titre: "i", cible: [105, 70, 38], distance: 170, theta: 2.75, phi: 1.15, murs: "auto" }, { anime: false }),
  evier: () => window.demo.moteur.setVue({ id: "e", titre: "e", cible: [150, 20, 42], distance: 110, theta: 2.9, phi: 1.1, murs: "auto" }, { anime: false }),
  table: () => window.demo.moteur.setVue({ id: "t", titre: "t", cible: [129, 226, 22], distance: 210, theta: 3.35, phi: 1.0, murs: "auto" }, { anime: false }),
  planche: () => window.demo.moteur.setVue({ id: "p", titre: "p", cible: [172, 12, 38], distance: 110, theta: 2.75, phi: 1.0, murs: "auto" }, { anime: false }),
};
const etape = async (nom, f) => { await p.evaluate(f); await p.waitForTimeout(1200); await p.evaluate(() => window.demo.moteur.rendre()); await p.locator("#v3d canvas").first().screenshot({ path: path.join(sortie, `${nom}.png`) }); };
const seules = process.argv[3]?.split(",") ?? Object.keys(VUES);
for (const v of seules) await etape(`avant-${v}`, VUES[v]);
const caches = await p.evaluate(() => window.demo.appliquer());
console.log("blocs cachés :", caches, "poses :", JSON.stringify(await p.evaluate(() => window.demo.poses.map((x) => x.nom))));
for (const v of seules) await etape(`apres-${v}`, VUES[v]);
await etape("apres-cuisine-soir", () => { window.demo.moteur.setAmbiance("soir"); window.demo.soir(true); window.demo.moteur.setVue("cuisine", { anime: false }); });
await nav.close();
serveur.close();
console.log(err.length ? "ERREURS:\n" + [...new Set(err)].join("\n") : "aucune erreur");
