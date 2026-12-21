// Banc d'essai de l'interface MCP Apps : node scripts/configurateur/essai-app-mcp.mjs <sortie>
import { build } from "esbuild";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ici = path.dirname(fileURLToPath(import.meta.url));
const app = path.resolve(ici, "../..");
const sortie = path.resolve(process.argv[2] ?? path.join(app, ".captures-configurateur"));
fs.mkdirSync(sortie, { recursive: true });
const { chromium } = createRequire(import.meta.url)("playwright");
const js = fs.readFileSync(path.join(app, "public/configurateur/app-mcp.js"), "utf8");
const htmlApp = `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"></head><body style="margin:0"><div id="app"></div><script>${js.replace(/<\/script/gi, "<\\/script")}</script></body></html>`;
const hote = await build({ entryPoints: [path.join(ici, "hote-essai.ts")], bundle: true, write: false, format: "iife", define: { HTML_APP: JSON.stringify(htmlApp) }, logLevel: "error" });
fs.writeFileSync(path.join(sortie, "hote.html"), `<!DOCTYPE html><html><body><script>${hote.outputFiles[0].text}</script></body></html>`);

const nav = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const erreurs = [];
try {
  const p = await nav.newPage({ viewport: { width: 1060, height: 720 } });
  p.on("pageerror", (e) => erreurs.push(String(e)));
  p.on("console", (m) => { if (m.type() === "error") erreurs.push(m.text()); });
  await p.goto("file://" + path.join(sortie, "hote.html"));
  await p.waitForFunction(() => window.journal?.initialise, null, { timeout: 30000 });
  const cadre = p.frameLocator("iframe");
  await cadre.locator("canvas").waitFor({ timeout: 30000 });
  await p.waitForTimeout(6000); // captures automatiques
  await p.screenshot({ path: path.join(sortie, "app-mcp-1.png") });
  await cadre.getByRole("button", { name: "Poser une note", exact: true }).click();
  await cadre.locator("canvas").click({ position: { x: 330, y: 330 } });
  await cadre.locator("textarea").fill("Le comptoir devrait être 2 po plus long");
  await cadre.getByRole("button", { name: "Enregistrer", exact: true }).click();
  await p.waitForTimeout(800);
  await cadre.getByRole("button", { name: "Envoyer mes notes à Claude", exact: true }).click();
  await p.waitForTimeout(800);
  await cadre.getByRole("button", { name: "Options et finis", exact: true }).click();
  await cadre.getByRole("button", { name: "Cuisinière (four non intégré)", exact: true }).click();
  await p.waitForTimeout(800);
  await p.screenshot({ path: path.join(sortie, "app-mcp-2.png") });
  const j = await p.evaluate(() => window.journal);
  console.log(JSON.stringify({
    appels: j.appels.map((a) => `${a.name}${a.name === "configurateur_capture" ? `:${a.arguments.vue}:${String(a.arguments.base64).length}` : ""}`),
    note: j.appels.find((a) => a.name === "configurateur_notes_ajouter")?.arguments,
    messages: j.messages,
  }, null, 1));
} finally {
  await nav.close();
  if (erreurs.length) console.log("ERREURS:\n" + erreurs.join("\n"));
}
