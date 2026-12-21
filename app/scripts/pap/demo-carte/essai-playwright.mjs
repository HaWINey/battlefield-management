// Essai de <CartePap> dans WebKit (Playwright) : iPhone 15 et iPad, captures, gestes, fluidité (plan 18, T1.5, chantier B).
// Usage : node essai-playwright.mjs <url de la démo> <dossier des captures>   (Playwright installé à côté)
import { chromium, devices, webkit } from "playwright";
const [base = "http://127.0.0.1:8790/", sortie = "./captures"] = process.argv.slice(2);
const resultats = {};
const attendreCarte = async (page) => {
  await page.waitForFunction(() => window.__evenements?.includes("prete"), null, { timeout: 60000 });
  await page.waitForFunction(() => window.__carte?.areTilesLoaded() && window.__chargements > 0, null, { timeout: 60000 });
  await page.waitForTimeout(800);
};
const ecran = (page, x) => page.evaluate(([lng, lat]) => { const p = window.__carte.project([lng, lat]); const r = window.__carte.getCanvas().getBoundingClientRect(); return { x: p.x + r.left, y: p.y + r.top }; }, x);

async function iphone(moteur, nom) {
  const b = await moteur.launch();
  const ctx = await b.newContext({ ...devices["iPhone 15"] });
  const page = await ctx.newPage();
  const erreurs = [];
  page.on("pageerror", (e) => erreurs.push(String(e)));
  page.on("console", (m) => m.type() === "error" && erreurs.push(m.text()));
  await page.goto(base + "?n=5000&zoom=14.3");
  await attendreCarte(page);
  await page.screenshot({ path: `${sortie}/${nom}-iphone15-normal.png` });
  // Toucher une épingle
  const cible = await page.evaluate(() => { const f = window.__carte.queryRenderedFeatures({ layers: ["pap-points-cercles"] }); const c = window.__carte.getCanvas().getBoundingClientRect(); const pts = f.map((x) => ({ id: x.properties.id, p: window.__carte.project(x.geometry.coordinates) })).filter((x) => x.p.x > 60 && x.p.x < c.width - 60 && x.p.y > 100 && x.p.y < c.height - 100); return pts[0]; });
  const r = await page.evaluate(() => window.__carte.getCanvas().getBoundingClientRect().top);
  await page.touchscreen.tap(cible.p.x, cible.p.y + r);
  await page.waitForTimeout(500);
  const evPoint = await page.evaluate(() => window.__evenements.filter((e) => e.startsWith("point:")));
  await page.screenshot({ path: `${sortie}/${nom}-iphone15-selection.png` });
  // Pictogrammes (zoom rapproché)
  await page.evaluate(() => window.__carte.jumpTo({ zoom: 16.5 }));
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${sortie}/${nom}-iphone15-pictos.png` });
  await page.evaluate(() => window.__carte.jumpTo({ zoom: 14.3 }));
  // Plein soleil
  await page.evaluate(() => window.__soleil(true));
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${sortie}/${nom}-iphone15-soleil.png` });
  await page.evaluate(() => window.__soleil(false));
  // Dézoom : groupes (seuil 2000)
  await page.goto(base + "?n=5000&zoom=12.5&seuil=2000");
  await attendreCarte(page);
  await page.screenshot({ path: `${sortie}/${nom}-iphone15-groupes.png` });
  const zAvant = await page.evaluate(() => window.__carte.getZoom());
  const g = await page.evaluate(() => { const f = window.__carte.queryRenderedFeatures({ layers: ["pap-groupes"] }); return f[0] && window.__carte.project(f[0].geometry.coordinates); });
  const r2 = await page.evaluate(() => window.__carte.getCanvas().getBoundingClientRect().top);
  if (g) await page.touchscreen.tap(g.x, g.y + r2);
  await page.waitForTimeout(900);
  const zApres = await page.evaluate(() => window.__carte.getZoom());
  // Fluidité : référence sans épingle, puis 5 000 épingles toutes visibles, sans regroupement
  await page.goto(base + "?n=0&zoom=12.7&seuil=99999");
  await attendreCarte(page);
  const reference = await page.evaluate(() => window.__mesurer(5000));
  await page.goto(base + "?n=5000&zoom=12.7&seuil=99999");
  await attendreCarte(page);
  const visibles = await page.evaluate(() => new Set(window.__carte.queryRenderedFeatures({ layers: ["pap-points-cercles"] }).map((f) => f.properties.id)).size);
  const mesure = await page.evaluate(() => window.__mesurer(5000));
  const majMs = await page.evaluate(async () => {
    const c = window.__carte;
    const fc = { type: "FeatureCollection", features: Array.from({ length: 5000 }, (_, i) => ({ type: "Feature", geometry: { type: "Point", coordinates: [-71.31 + Math.random() * 0.07, 46.845 + Math.random() * 0.04] }, properties: { id: "x" + i, c: "#16a34a", k: "#ffffff" } })) };
    const t = performance.now();
    c.getSource("pap-points").setData(fc);
    await new Promise((r) => c.once("idle", r));
    return Math.round(performance.now() - t);
  });
  await page.screenshot({ path: `${sortie}/${nom}-iphone15-5000.png` });
  resultats[`${nom}-iphone15`] = { evPoint, groupeZoom: [Math.round(zAvant * 10) / 10, Math.round(zApres * 10) / 10], visibles, reference, mesure, majMs, erreurs: erreurs.slice(0, 5) };
  await b.close();
}

async function ipad(moteur, nom) {
  const b = await moteur.launch();
  const d = devices["iPad (gen 7) landscape"] ?? devices["iPad Pro 11 landscape"];
  const ctx = await b.newContext({ ...d });
  const page = await ctx.newPage();
  const erreurs = [];
  page.on("pageerror", (e) => erreurs.push(String(e)));
  await page.goto(base + "?n=5000&zoom=14");
  await attendreCarte(page);
  await page.screenshot({ path: `${sortie}/${nom}-ipad-paysage.png` });
  // Dessin au doigt : 4 touchers = 4 sommets
  await page.evaluate(() => window.__dessin(true));
  await page.waitForTimeout(400);
  const top = await page.evaluate(() => window.__carte.getCanvas().getBoundingClientRect().top);
  for (const [x, y] of [[300, 200], [520, 180], [560, 400], [320, 420]]) {
    await page.touchscreen.tap(x, y + top);
    await page.waitForTimeout(150);
  }
  // WebKit sans écran ne présente pas toujours l'image rendue après un toucher sans mouvement : un déplacement
  // d'un pixel force la présentation (artefact du mode sans écran ; queryRenderedFeatures voit déjà le dessin).
  await page.evaluate(() => window.__carte.panBy([1, 0], { duration: 0 }));
  await page.waitForTimeout(800);
  const dessinRendu = await page.evaluate(() => window.__carte.queryRenderedFeatures({ layers: ["pap-dessin-sommets"] }).length);
  await page.screenshot({ path: `${sortie}/${nom}-ipad-dessin.png` });
  await page.getByRole("button", { name: "Terminer" }).tap();
  await page.waitForTimeout(600);
  const evFini = await page.evaluate(() => window.__evenements.filter((e) => e.startsWith("fini:")));
  await page.screenshot({ path: `${sortie}/${nom}-ipad-territoire.png` });
  resultats[`${nom}-ipad`] = { dessinRendu, evFini, erreurs: erreurs.slice(0, 5) };
  await b.close();
}

async function souris(moteur, nom) {
  // Ordinateur : appui long à la souris, dessin à main levée, déplacement d'un sommet.
  const b = await moteur.launch();
  const page = await b.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(base + "?n=5000&zoom=14");
  await attendreCarte(page);
  const top = await page.evaluate(() => window.__carte.getCanvas().getBoundingClientRect().top);
  await page.mouse.move(640, 400 + top);
  await page.mouse.down();
  await page.waitForTimeout(650);
  await page.mouse.up();
  await page.waitForTimeout(200);
  const evAppui = await page.evaluate(() => window.__evenements.filter((e) => e.startsWith("appui:")));
  // Appui court : aucun appui long
  await page.mouse.click(700, 300 + top);
  await page.waitForTimeout(700);
  const evAppui2 = await page.evaluate(() => window.__evenements.filter((e) => e.startsWith("appui:")).length);
  // Main levée : un cercle tracé en glissant
  await page.evaluate(() => window.__dessin(true));
  await page.waitForTimeout(300);
  await page.mouse.move(640 + 150, 400 + top);
  await page.mouse.down();
  for (let i = 1; i <= 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    await page.mouse.move(640 + 150 * Math.cos(a), 400 + top + 120 * Math.sin(a));
  }
  await page.mouse.up();
  await page.waitForTimeout(300);
  const sommets = await page.evaluate(() => window.__carte.querySourceFeatures("pap-dessin").filter((f) => f.geometry.type === "Point").length);
  // Déplacer le premier sommet
  const p0 = await page.evaluate(() => { const f = window.__carte.querySourceFeatures("pap-dessin").find((f) => f.properties.premier === 1); return window.__carte.project(f.geometry.coordinates); });
  await page.mouse.move(p0.x, p0.y + top);
  await page.mouse.down();
  await page.mouse.move(p0.x + 60, p0.y + top + 40, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  const p1 = await page.evaluate(() => { const f = window.__carte.querySourceFeatures("pap-dessin").find((f) => f.properties.premier === 1); return window.__carte.project(f.geometry.coordinates); });
  await page.screenshot({ path: `${sortie}/${nom}-ordinateur-main-levee.png` });
  await page.getByRole("button", { name: "Terminer" }).click();
  await page.waitForTimeout(300);
  const fini = await page.evaluate(() => window.__evenements.filter((e) => e.startsWith("fini:")));
  resultats[`${nom}-souris`] = { evAppui, appuisApresClicCourt: evAppui2, sommetsMainLevee: fini, sommetDeplace: [Math.round(p1.x - p0.x), Math.round(p1.y - p0.y)] };
  await b.close();
}

await iphone(webkit, "webkit");
await ipad(webkit, "webkit");
await souris(webkit, "webkit");
await iphone(chromium, "chromium");
console.log(JSON.stringify(resultats, null, 2));
