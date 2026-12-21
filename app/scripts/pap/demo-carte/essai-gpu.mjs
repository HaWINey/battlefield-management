// Fluidité de <CartePap> avec un vrai GPU (Chromium + ANGLE, carte graphique du serveur via /dev/dri) : plan 18, T1.5, chantier B.
// Usage (image mcr.microsoft.com/playwright:v1.55.0-jammy, --device /dev/dri) : node essai-gpu.mjs  (démo servie sur 127.0.0.1:8790)
import { chromium, devices } from "playwright";
const b = await chromium.launch({ args: ["--enable-gpu", "--ignore-gpu-blocklist", "--use-gl=angle", "--use-angle=gl-egl", "--enable-unsafe-swiftshader=false"] });
const out = {};
for (const n of ["5000&zoom=12.1", "5000&zoom=12.1&soleil=1", "20000&zoom=12.1"]) {
  const ctx = await b.newContext({ ...devices["iPhone 15"] });
  const page = await ctx.newPage();
  await page.goto(`http://127.0.0.1:8790/?n=${n}&seuil=99999`);
  await page.waitForFunction(() => window.__evenements?.includes("prete"), null, { timeout: 60000 });
  await page.waitForFunction(() => window.__carte?.areTilesLoaded() && window.__chargements > 0, null, { timeout: 60000 });
  await page.waitForTimeout(1000);
  out.renderer = await page.evaluate(() => { const gl = window.__carte.painter.context.gl; const e = gl.getExtension("WEBGL_debug_renderer_info"); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER); });
  out[n] = { visibles: await page.evaluate(() => new Set(window.__carte.queryRenderedFeatures({ layers: ["pap-points-cercles"] }).map((f) => f.properties.id)).size), ...(await page.evaluate(() => window.__mesurer(5000))) };
  await ctx.close();
}
console.log(JSON.stringify(out));
await b.close();
