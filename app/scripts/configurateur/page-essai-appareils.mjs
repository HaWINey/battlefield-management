// Captures de la page client du configurateur sur téléphone et iPad (portrait + paysage).
// Usage : node scripts/configurateur/page-essai-appareils.mjs <sortie> [--sans-paquet]
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const out = path.resolve(process.argv[2]);
fs.mkdirSync(out, { recursive: true });
if (!process.argv.includes("--sans-paquet")) {
  const js = `require('esbuild').build({entryPoints:['/w/app/scripts/configurateur/page-essai.tsx'],bundle:true,outfile:'/o/page.js',format:'iife',jsx:'automatic',loader:{'.module.css':'local-css','.woff2':'empty'},alias:{'@':'/w/app/src'},nodePaths:['/app/node_modules'],define:{'process.env.NODE_ENV':'"production"'},logLevel:'error'}).then(()=>console.log('paquet ok'))`;
  execFileSync("docker", ["run", "--rm", "--user", "1000:1000", "-v", `${path.dirname(app)}:/w:ro`, "-v", `${out}:/o`, "--workdir", "/app", "--entrypoint", "node", "crm-outils:latest", "-e", js], { stdio: "inherit" });
  // Tailwind de la prod : on reprend la feuille compilée du conteneur crm-app si elle existe.
  fs.writeFileSync(path.join(out, "page.html"), `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><link rel="stylesheet" href="tw.css"><link rel="stylesheet" href="page.css"><style>body{margin:0}</style></head><body><div id="r"></div><script src="page.js"></script></body></html>`);
}
const { chromium } = createRequire(import.meta.url)("playwright");
const nav = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const err = [];
const IPAD_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
const IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
globalThis.ETAPES = process.env.ETAPES ? [
  ["2-option", (p) => p.getByRole("button", { name: "Cuisinière (four non intégré)" }).click()],
  ["3-plan", (p) => p.getByRole("button", { name: "Plan 2D" }).click()],
  ["4-retour", (p) => p.getByRole("button", { name: "Plan 2D" }).click()],
  ["5-envoi", async (p) => { const b = p.getByRole("button", { name: /Envoyer mes choix/ }).first(); await b.scrollIntoViewIfNeeded(); await b.click(); }],
] : [];
const appareils = (process.env.APPAREILS || "cell,cell-paysage,ipad,ipad-paysage,ipad-mini").split(",");
const tous = {
  "cell": [{ width: 390, height: 844 }, true, IPHONE_UA],
  "cell-petit": [{ width: 375, height: 667 }, true, IPHONE_UA],
  "cell-paysage": [{ width: 844, height: 390 }, true, IPHONE_UA],
  "ipad": [{ width: 820, height: 1180 }, false, IPAD_UA],
  "ipad-paysage": [{ width: 1180, height: 820 }, false, IPAD_UA],
  "ipad-mini": [{ width: 744, height: 1133 }, false, IPAD_UA],
};
for (const nom of appareils) {
  const [vp, mobile, ua] = tous[nom];
  const p = await nav.newPage({ viewport: vp, isMobile: mobile, hasTouch: true, userAgent: ua, deviceScaleFactor: 1 });
  p.on("pageerror", (e) => err.push(nom + ": " + String(e)));
  await p.goto("file://" + path.join(out, "page.html"));
  await p.waitForTimeout(Number(process.env.ATTENTE || 14000));
  await p.screenshot({ path: path.join(out, `${nom}-1.png`) });
  const deb = await p.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, sh: document.documentElement.scrollHeight, ch: document.documentElement.clientHeight }));
  console.log(nom, JSON.stringify(deb));
  for (const [etape, f] of (globalThis.ETAPES || [])) { try { await f(p); await p.waitForTimeout(1500); await p.screenshot({ path: path.join(out, `${nom}-${etape}.png`) }); } catch (e) { err.push(nom + " " + etape + ": " + e.message.split("\n")[0]); } }
  await p.close();
}
await nav.close();
console.log(err.length ? "ERREURS:\n" + err.join("\n") : "aucune erreur JS");
