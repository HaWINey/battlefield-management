/**
 * Import du catalogue Patrick Morin (fiches produits publiques) — L'admin, 2026-11-08.
 *   scripts/crm-script.sh app/prisma/import-catalogue-patrick-morin.ts                 → ESSAI : compte les fiches, en lit 5
 *   … --go [--max 8000]                                                              → écrit (une page toutes les 2,5 s)
 *   … --go --tout --max 20000                                                         → TOUT le catalogue (L'admin, 2026-11-09 : « ajoute vraiment tout »)
 * Respect du site : robots.txt relu au départ (arrêt s'il interdit tout ou les fiches), seulement les URL du plan du
 * site, user-agent honnête, une requête à la fois, pause entre les pages, arrêt après 20 échecs de suite.
 * Par défaut catalogue PARTIEL : produits utiles à Exemple (patrick-morin.ts, produitUtile) ; --tout = toutes les fiches. Une fiche lue il y a moins de 6 jours
 * n'est pas relue (le script peut être relancé : il reprend là où il s'est arrêté, puis rafraîchit les prix).
 */
import { prisma } from "../src/lib/prisma";
import { prismaOrg } from "../src/lib/organisation/db";
import { PM_SITEMAPS, estFicheProduit, lireFichePatrickMorin, produitUtile } from "../src/lib/catalogue/patrick-morin";

const GO = process.argv.includes("--go");
const TOUT = process.argv.includes("--tout");
const iMax = process.argv.indexOf("--max");
const MAX = iMax > 0 ? Number(process.argv[iMax + 1]) : 8000;
const PAUSE_MS = 2500;
const UA = `Mozilla/5.0 (compatible; CRM/1.0; catalogue de prix interne${process.env.AUTH_URL ? `; +${process.env.AUTH_URL}` : ""})`;
const attendre = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function lire(url: string): Promise<string | null> {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), 30_000);
  try {
    const r = await fetch(url, { signal: c.signal, headers: { "User-Agent": UA, Accept: "text/html,application/xml", "Accept-Language": "fr-CA" } });
    if (r.status === 429 || r.status === 503) throw new Error(`site surchargé (${r.status})`);
    return r.ok ? await r.text() : null;
  } finally {
    clearTimeout(t);
  }
}

async function main() {
  const { db, orgId } = await prismaOrg();
  const robots = (await lire("https://patrickmorin.com/robots.txt")) ?? "";
  // Règles du groupe « User-agent: * » seulement : arrêt si tout le site ou /fr/ est interdit.
  let groupeEtoile = false;
  let interdit = false;
  for (const brute of robots.split(/\r?\n/)) {
    const l = brute.replace(/#.*$/, "").trim();
    const ua = /^user-agent:\s*(.+)$/i.exec(l);
    if (ua) { groupeEtoile = ua[1].trim() === "*"; continue; }
    const dis = /^disallow:\s*(\S*)$/i.exec(l);
    if (groupeEtoile && dis && ["/", "/fr", "/fr/"].includes(dis[1])) interdit = true;
  }
  if (interdit) {
    console.log("robots.txt interdit maintenant la lecture des fiches : arrêt.");
    return;
  }
  const vendor =
    (await db.vendor.findFirst({ where: { nom: { contains: "patrick morin", mode: "insensitive" } } })) ??
    (GO ? await db.vendor.create({ data: { organizationId: orgId, nom: "Patrick Morin", typeFournisseur: "QUINCAILLERIE", siteWeb: "https://patrickmorin.com", source: "CATALOGUE", notes: "Catalogue lu sur patrickmorin.com (prix détail en ligne)." } }) : null);
  if (vendor && !vendor.typeFournisseur && GO) await db.vendor.update({ where: { id: vendor.id }, data: { typeFournisseur: "QUINCAILLERIE", siteWeb: vendor.siteWeb ?? "https://patrickmorin.com" } });

  const urls: string[] = [];
  for (const sm of PM_SITEMAPS) {
    const xml = (await lire(sm)) ?? "";
    for (const m of xml.matchAll(/<loc>([^<]+)<\/loc>/g)) if (estFicheProduit(m[1]) && (TOUT || produitUtile(m[1]))) urls.push(m[1]);
    await attendre(PAUSE_MS);
  }
  const recents = new Set(
    vendor
      ? (await prisma.productListing.findMany({ where: { vendorId: vendor.id, recupereLe: { gte: new Date(Date.now() - 6 * 86_400_000) } }, select: { sku: true } })).map((p) => p.sku)
      : [],
  );
  const aLire = urls.filter((u) => !recents.has(u.match(/-(\d{5,})$/)?.[1] ?? "")).slice(0, GO ? MAX : 5);
  console.log(`${GO ? "=== RÉEL ===" : "=== ESSAI ==="} ${urls.length} fiches ${TOUT ? "(TOUT le catalogue)" : "utiles"} au plan du site, ${recents.size} déjà à jour, ${aLire.length} à lire (≈ ${Math.round((aLire.length * (PAUSE_MS + 900)) / 60000)} min)`);

  let ok = 0, vides = 0, erreurs = 0, suite = 0;
  for (const [i, url] of aLire.entries()) {
    try {
      const html = await lire(url);
      const f = html ? lireFichePatrickMorin(html, url) : null;
      if (!f) { vides++; } else {
        suite = 0;
        ok++;
        if (!GO) console.log(`  ${f.sku} · ${f.nomProduit} · ${f.marque ?? "—"} · ${f.prix ?? "?"} $${f.enSpecial ? ` (régulier ${f.prixRegulier})` : ""} · ${f.categorie ?? "—"}`);
        else {
          const data = { nomProduit: f.nomProduit, marque: f.marque, categorie: f.categorie, url: f.url, imageUrl: f.imageUrl, prix: f.prix, prixRegulier: f.prixRegulier, enSpecial: f.enSpecial, disponible: f.disponible, source: "WEB_PUBLIC", actif: true, recupereLe: new Date() };
          await prisma.productListing.upsert({ where: { vendorId_sku: { vendorId: vendor!.id, sku: f.sku } }, create: { ...data, vendorId: vendor!.id, sku: f.sku }, update: data });
        }
      }
    } catch (e) {
      erreurs++;
      suite++;
      console.log(`  ✗ ${url} : ${(e as Error).message.slice(0, 100)}`);
      if (suite >= 20) { console.log("20 échecs de suite : arrêt (site indisponible ou refus)."); break; }
      await attendre(30_000); // on ralentit après une erreur
    }
    if (GO && (i + 1) % 100 === 0) console.log(`  … ${i + 1}/${aLire.length} : ${ok} produits, ${vides} pages sans produit, ${erreurs} erreurs`);
    await attendre(PAUSE_MS);
  }
  console.log(`Terminé : ${ok} produit(s) lus, ${vides} page(s) sans produit, ${erreurs} erreur(s).`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
