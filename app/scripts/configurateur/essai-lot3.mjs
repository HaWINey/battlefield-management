// Captures du lot 3 : node scripts/configurateur/essai-lot3.mjs <sortie>
import { build } from "esbuild";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const ici = path.dirname(fileURLToPath(import.meta.url));
const sortie = path.resolve(process.argv[2]);
fs.mkdirSync(sortie, { recursive: true });
const { chromium } = createRequire(import.meta.url)("playwright");
const r = await build({ entryPoints: [path.join(ici, "demo-lot3.ts")], bundle: true, write: false, format: "iife", logLevel: "error" });
fs.writeFileSync(path.join(sortie, "demo.html"), `<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body{margin:0}#v3d{width:1000px;height:700px;position:relative}</style></head><body><div id="v3d"></div><script>${r.outputFiles[0].text}</script></body></html>`);
const nav = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const erreurs = [];
try {
  const p = await nav.newPage({ viewport: { width: 1000, height: 700 } });
  p.on("pageerror", (e) => erreurs.push(String(e)));
  await p.goto("file://" + path.join(sortie, "demo.html"));
  await p.waitForFunction(() => window.demo);
  const prise = async (nom, f) => { await p.evaluate(f); await p.waitForTimeout(900); await p.evaluate(() => window.demo.moteur.rendre()); await p.locator("#v3d canvas").screenshot({ path: path.join(sortie, nom + ".png") }); };
  await prise("1-frigo-barre", () => { const m = window.demo.moteur; m.setVue("frigo", { anime: false }); });
  await prise("2-frigo-bouton", () => { const m = window.demo.moteur; m.setChoix({ styles: { formePoignees: "bouton" } }, { fondu: false }); m.setVue("frigo", { anime: false }); });
  await prise("3-frigo-encastree-semilustre", () => { const m = window.demo.moteur; m.setChoix({ styles: { formePoignees: "encastree", finitionPeinture: "semiLustre" } }, { fondu: false }); m.setVue("frigo", { anime: false }); });
  await prise("4-cuisson", () => { const m = window.demo.moteur; m.setChoix({ styles: { formePoignees: "barre" } }, { fondu: false }); m.setVue({ id: "x", titre: "x", cible: [90, 10, 36], distance: 120, theta: 0.2, phi: 0.75 }, { anime: false }); });
  await prise("5-cuisiniere", () => { const m = window.demo.moteur; m.setChoix({ variantes: { cuisson: "cuisiniere" } }, { fondu: false }); m.setVue({ id: "x", titre: "x", cible: [90, 10, 36], distance: 120, theta: 0.2, phi: 0.75 }, { anime: false }); });
  await prise("6-visite", () => { const m = window.demo.moteur; m.setVisite(true); });
  const pos1 = await p.evaluate(() => { const m = window.demo.moteur; const a = m.camera.position.clone(); for (let i = 0; i < 40; i++) m.deplacer(6); const b = m.camera.position; return { avant: [a.x, a.z], apres: [b.x, b.z], enVisite: m.estEnVisite() }; });
  await prise("7-visite-avance", () => {});
  const sortie2 = await p.evaluate(() => { const m = window.demo.moteur; m.recentrer(); return m.estEnVisite(); });
  console.log(JSON.stringify({ pos1, enVisiteApresRecentrer: sortie2 }));
} finally { await nav.close(); if (erreurs.length) console.log("ERREURS:\n" + erreurs.join("\n")); }
