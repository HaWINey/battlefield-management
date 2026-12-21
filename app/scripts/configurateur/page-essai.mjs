// Banc d'essai de la page client : construit avec les modules de la prod (image crm-outils), puis captures Playwright.
// Usage : node scripts/configurateur/page-essai.mjs <sortie>
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const out = path.resolve(process.argv[2]);
const js = `require('esbuild').build({entryPoints:['/w/app/scripts/configurateur/page-essai.tsx'],bundle:true,outfile:'/o/page.js',format:'iife',jsx:'automatic',loader:{'.module.css':'local-css','.woff2':'empty'},alias:{'@':'/w/app/src'},nodePaths:['/app/node_modules'],define:{'process.env.NODE_ENV':'"production"'},logLevel:'error'}).then(()=>console.log('paquet ok'))`;
execFileSync("docker", ["run", "--rm", "--user", "1000:1000", "-v", `${path.dirname(app)}:/w:ro`, "-v", `${out}:/o`, "--workdir", "/app", "--entrypoint", "node", "crm-outils:latest", "-e", js], { stdio: "inherit" });
fs.writeFileSync(path.join(out, "page.html"), `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="page.css"><style>body{margin:0}</style></head><body><div id="r"></div><script src="page.js"></script></body></html>`);
const { chromium } = createRequire(import.meta.url)("playwright");
const nav = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const err = [];
for (const [nom, vp, mobile] of [["ordi", { width: 1366, height: 820 }, false], ["cell", { width: 390, height: 844 }, true]]) {
  const p = await nav.newPage({ viewport: vp, isMobile: mobile, hasTouch: mobile });
  p.on("pageerror", (e) => err.push(nom + ": " + String(e)));
  await p.goto("file://" + path.join(out, "page.html"));
  await p.waitForTimeout(16000); // 3D + vignettes
  await p.screenshot({ path: path.join(out, `${nom}-1.png`) });
  await p.getByRole("button", { name: "Cuisinière (four non intégré)" }).click();
  await p.waitForTimeout(2500);
  await p.screenshot({ path: path.join(out, `${nom}-2-cuisson.png`) });
  if (!mobile) {
    await p.getByRole("button", { name: "Plan 2D" }).click(); await p.waitForTimeout(800);
    await p.screenshot({ path: path.join(out, `${nom}-3-plan.png`) });
    await p.getByRole("button", { name: "Plan 2D" }).click();
    await p.getByRole("button", { name: /Jour/ }).click(); await p.waitForTimeout(2500);
    await p.screenshot({ path: path.join(out, `${nom}-4-soir.png`) });
    await p.getByRole("button", { name: /Envoyer mes choix/ }).click(); await p.waitForTimeout(1500);
    await p.screenshot({ path: path.join(out, `${nom}-5-recap.png`) });
  }
}
await nav.close();
console.log(err.length ? "ERREURS:\n" + err.join("\n") : "aucune erreur JS");
