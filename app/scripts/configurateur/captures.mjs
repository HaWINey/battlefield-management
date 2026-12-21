// Captures comparées : moteur TypeScript (scène fixtures/demo-cuisine.json) vs configurateur de référence (exemples/).
// Usage : node scripts/configurateur/captures.mjs <dossier-sortie>
import { build } from "esbuild";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ici = path.dirname(fileURLToPath(import.meta.url));
const app = path.resolve(ici, "../..");
const sortie = path.resolve(process.argv[2] ?? path.join(app, ".captures-configurateur"));
fs.mkdirSync(sortie, { recursive: true });
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const r = await build({ entryPoints: [path.join(ici, "demo-entree.ts")], bundle: true, write: false, format: "iife", platform: "browser", logLevel: "error" });
const js = r.outputFiles[0].text;
const page = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%}#v3d{width:1200px;height:800px}</style></head><body><div id="v3d"></div><script>${js}</script></body></html>`;
fs.writeFileSync(path.join(sortie, "demo.html"), page);

const VUES = [["cuisine", "kit"], ["frigo", "right"], ["sam", "din"], ["ensemble", "iso"]];
const nav = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
try {
  const p = await nav.newPage({ viewport: { width: 1200, height: 800 } });
  const erreurs = [];
  p.on("pageerror", (e) => erreurs.push(String(e)));
  await p.goto("file://" + path.join(sortie, "demo.html"));
  await p.waitForFunction(() => window.demo, null, { timeout: 60000 });
  for (const [vue] of VUES) {
    await p.evaluate((v) => { window.demo.moteur.setVue(v); window.demo.moteur.rendre(); }, vue);
    await p.waitForTimeout(300);
    await p.locator("#v3d canvas").screenshot({ path: path.join(sortie, `nouveau-${vue}.png`) });
  }
  const ref = await nav.newPage({ viewport: { width: 1560, height: 900 } });
  ref.on("pageerror", (e) => erreurs.push("ref: " + String(e)));
  await ref.goto("file://" + path.resolve(app, "../docs/configurateur/exemples/demo-cuisine-version-client-complete.html"));
  await ref.waitForTimeout(3000);
  for (const [vue, v] of VUES) {
    await ref.evaluate((v) => setView(v), v);
    await ref.waitForTimeout(500);
    await ref.locator("#v3d canvas").first().screenshot({ path: path.join(sortie, `reference-${vue}.png`) });
  }
  if (erreurs.length) console.log("ERREURS:\n" + erreurs.join("\n"));
  console.log("captures dans " + sortie);
} finally {
  await nav.close();
}
