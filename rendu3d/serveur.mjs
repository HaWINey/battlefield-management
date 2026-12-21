/**
 * Service de rendu 3D du CRM (réseau Docker interne seulement, aucun port publié).
 *
 * POST /rendre  { scene, choix, catalogue, largeur?, hauteur?, travaux: [{ vue, photo?: { echantillons?, delaiMaxMs? } }] }
 *   → { ok, gpu, images: [{ vue, photo, type, base64, ms } | { vue, erreur }] }
 * GET  /sante   → { ok, gpu }
 *
 * Un seul Chromium, gardé ouvert ; une demande à la fois (file). La page /rendu-serveur du CRM ne contient aucune
 * donnée : la scène arrive ici, dans le corps de la demande, et repart en images.
 */
import http from "node:http";
import { chromium } from "playwright";

const PORT = Number(process.env.PORT ?? 8095);
const CRM = process.env.CRM_URL ?? "http://crm-app:3000";
const MAX_CORPS = 8 * 1024 * 1024;
const ARGS = ["--use-gl=angle", "--use-angle=gl-egl", "--ignore-gpu-blocklist", "--enable-gpu-rasterization", "--disable-dev-shm-usage"];

let navigateur = null;
let gpu = null;

async function lancer() {
  if (navigateur?.isConnected()) return navigateur;
  navigateur = await chromium.launch({ headless: true, args: ARGS });
  navigateur.on("disconnected", () => { navigateur = null; });
  const p = await navigateur.newPage();
  gpu = await p.evaluate(() => {
    const g = document.createElement("canvas").getContext("webgl2");
    const e = g?.getExtension("WEBGL_debug_renderer_info");
    return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : null;
  }).catch(() => null);
  await p.close();
  console.log(`[rendu3d] Chromium prêt, WebGL : ${gpu}`);
  return navigateur;
}

/** File : une demande à la fois (une seule carte, et le lancer de rayons la prend toute). */
let file = Promise.resolve();
const enFile = (f) => { const r = file.then(f, f); file = r.catch(() => undefined); return r; };

async function rendre(d) {
  const b = await lancer();
  const largeur = Math.min(2400, Math.max(320, Math.round(d.largeur ?? 1600)));
  const hauteur = Math.min(2400, Math.max(240, Math.round(d.hauteur ?? 1000)));
  const ctx = await b.newContext({ viewport: { width: largeur, height: hauteur }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const erreurs = [];
  page.on("pageerror", (e) => erreurs.push(String(e?.message ?? e)));
  try {
    await page.goto(`${CRM}/rendu-serveur`, { waitUntil: "load", timeout: 30_000 });
    await page.waitForFunction(() => !!window.__rendu, null, { timeout: 30_000 });
    await page.evaluate((p) => window.__rendu.charger(p), { scene: d.scene, choix: d.choix ?? null, catalogue: d.catalogue ?? [] });
    const images = [];
    for (const t of d.travaux ?? []) {
      const t0 = Date.now();
      try {
        const r = await page.evaluate((x) => window.__rendu.rendre(x), t);
        images.push({ vue: t.vue, photo: !!t.photo, type: r.type, base64: r.base64, ms: Date.now() - t0 });
      } catch (e) {
        images.push({ vue: t.vue, erreur: String(e?.message ?? e).slice(0, 300) });
      }
    }
    return { ok: true, gpu, images, erreurs: erreurs.slice(0, 5) };
  } finally {
    await ctx.close().catch(() => undefined);
  }
}

function lireCorps(req) {
  return new Promise((ok, ko) => {
    let n = 0; const morceaux = [];
    req.on("data", (c) => { n += c.length; if (n > MAX_CORPS) { ko(new Error("Corps trop lourd")); req.destroy(); } else morceaux.push(c); });
    req.on("end", () => ok(Buffer.concat(morceaux).toString("utf8")));
    req.on("error", ko);
  });
}

const json = (res, code, o) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };

http.createServer(async (req, res) => {
  try {
    if (req.method === "GET" && req.url === "/sante") return json(res, 200, { ok: true, gpu });
    if (req.method === "POST" && req.url === "/rendre") {
      const d = JSON.parse(await lireCorps(req));
      if (!d?.scene || !Array.isArray(d.travaux) || !d.travaux.length || d.travaux.length > 12) return json(res, 400, { ok: false, erreur: "Demande invalide." });
      const r = await enFile(() => rendre(d));
      return json(res, 200, r);
    }
    json(res, 404, { ok: false, erreur: "Introuvable." });
  } catch (e) {
    console.error("[rendu3d]", e);
    json(res, 500, { ok: false, erreur: String(e?.message ?? e).slice(0, 300) });
  }
}).listen(PORT, () => {
  console.log(`[rendu3d] écoute sur ${PORT}, CRM ${CRM}`);
  lancer().catch((e) => console.error("[rendu3d] lancement :", e));
});
