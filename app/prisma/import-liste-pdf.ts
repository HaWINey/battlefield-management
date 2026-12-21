/**
 * Import d'une liste de prix PDF de fournisseur dans son catalogue (L'admin, 2026-11-08 : Pavé Sélect 2026).
 *   scripts/crm-script.sh app/prisma/import-liste-pdf.ts --vendor <id> --fichier <nom dans uploads>          → ESSAI (affiche les lignes)
 *   … --go                                                                                                → écrit
 * Le texte du PDF est lu (pdf-parse), découpé par pages, et l'IA (OPENROUTER_MODEL) en extrait les lignes de prix
 * TELLES QU'ÉCRITES (code, produit, couleur, prix, unité). Contrôles en code : prix > 0, code unique, unité connue.
 * Source « LISTE_FOURNISSEUR » (plan Battlefield rang 2 : liste de prix du fournisseur). Le PDF reste dans uploads.
 */
import path from "node:path";
import { prisma } from "../src/lib/prisma";
import { prismaOrg } from "../src/lib/organisation/db";
import { appelOpenRouterChat, extractJson } from "../src/lib/llm";
import { cleTeleversement, stockage } from "../src/lib/storage";

const arg = (n: string) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
const GO = process.argv.includes("--go");
const VENDOR = arg("--vendor");
const FICHIER = arg("--fichier");
const MODELE = process.env.OPENROUTER_MODEL ?? "anthropic/claude-sonnet-4.5";

interface Ligne { code: string; produit: string; couleur: string | null; prix: number; unite: string; categorie: string | null; note: string | null }

const CONSIGNE = `Tu extrais les lignes de prix d'une liste de prix de fournisseur de pavé et d'aménagement paysager (texte brut d'un PDF, colonnes parfois décalées).
Réponds UNIQUEMENT en JSON : {"lignes": [{"code": "...", "produit": "...", "couleur": "...|null", "prix": 0.00, "unite": "pi²|pi lin.|un.|palette|sac|tonne|vg³|...", "categorie": "Dalles|Pavés|Pavés colossaux|Perméable|Murets et bordures|Marches|Colonnes|Couronnes|Pas japonais|Foyers|Accessoires|Autres", "note": "...|null"}]}
Règles :
- Une ligne par code produit qui a un prix. Le code ressemble à « 07-CAPRDA-06 ». Sans code visible, n'invente pas : saute la ligne.
- "produit" = nom de la gamme avec son épaisseur/format tel qu'écrit dans l'en-tête de la section (ex. « Capri - 60mm », « Tena 12 x 24 - 100mm », « Ora - Muret »), plus la pièce si la ligne en précise une (ex. « Ora - Muret — pièce de coin »).
- "couleur" = la couleur en français seulement (ex. « Charbon cendré »), sinon null.
- "prix" = le montant TEL QU'ÉCRIT (« $11,19 » → 11.19). N'invente et ne calcule jamais un prix.
- "unite" = l'unité écrite à côté du prix (« / PI2 - FT2 » → « pi² », « / UN. » → « un. »).
- "note" = mention utile sur la même ligne (« commande spéciale seulement », format de vente), sinon null.
- Ignore dimensions, poids, rangs par palette, conditions de vente.`;

async function main() {
  const { db } = await prismaOrg();
  if (!VENDOR || !FICHIER) throw new Error("--vendor <id> et --fichier <nom dans uploads> requis");
  const v = await db.vendor.findUniqueOrThrow({ where: { id: VENDOR } });
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const pdfParse = require("pdf-parse/lib/pdf-parse.js");
  const pages: string[] = [];
  await pdfParse(await stockage().get(cleTeleversement(FICHIER)), {
    pagerender: async (page: { getTextContent: () => Promise<{ items: { str: string; transform: number[] }[] }> }) => {
      const c = await page.getTextContent();
      let derY: number | null = null;
      let t = "";
      for (const it of c.items) { if (derY !== null && Math.abs(it.transform[5] - derY) > 2) t += "\n"; t += it.str; derY = it.transform[5]; }
      pages.push(t);
      return t;
    },
  });
  const utiles = pages.map((t, i) => ({ no: i + 1, t })).filter((p) => /\$\s?\d/.test(p.t));
  console.log(`${v.nom} : ${pages.length} pages, ${utiles.length} avec des prix`);

  const toutes: Ligne[] = [];
  let cout = 0;
  for (let i = 0; i < utiles.length; i += 3) {
    const lot = utiles.slice(i, i + 3);
    const r = await appelOpenRouterChat({
      outil: "import-liste-pdf", model: MODELE, maxTokens: 8000, temperature: 0, json: true, timeoutMs: 180_000,
      messages: [{ role: "system", content: CONSIGNE }, { role: "user", content: lot.map((p) => `=== PAGE ${p.no} ===\n${p.t}`).join("\n\n") }],
    });
    cout += r.coutUsd ?? 0;
    const j = extractJson<{ lignes?: Ligne[] }>(r.contenu);
    const n = (j?.lignes ?? []).length;
    toutes.push(...(j?.lignes ?? []));
    console.log(`  pages ${lot.map((p) => p.no).join(",")} : ${n} ligne(s)`);
  }
  // Contrôles en code.
  const vu = new Set<string>();
  const ok: Ligne[] = [];
  for (const l of toutes) {
    const prix = Number(String(l.prix).replace(",", "."));
    const code = String(l.code ?? "").trim();
    if (!code || !(prix > 0 && prix < 100_000) || vu.has(code)) continue;
    vu.add(code);
    ok.push({ ...l, code, prix: Math.round(prix * 100) / 100 });
  }
  console.log(`\n${ok.length} ligne(s) valides (${toutes.length - ok.length} écartée(s)), coût IA ${cout.toFixed(3)} $`);
  for (const l of ok) console.log(`  ${l.code.padEnd(16)} ${(l.categorie ?? "").padEnd(18)} ${l.produit}${l.couleur ? ` — ${l.couleur}` : ""} : ${l.prix} $ / ${l.unite}${l.note ? ` (${l.note})` : ""}`);
  if (!GO) return;
  const maintenant = new Date();
  let crees = 0, maj = 0;
  for (const l of ok) {
    const data = {
      nomProduit: `${l.produit}${l.couleur ? ` — ${l.couleur}` : ""}`.slice(0, 300), categorie: l.categorie, prix: l.prix, uniteVente: l.unite,
      source: "LISTE_FOURNISSEUR", actif: true, recupereLe: maintenant, enSpecial: false, prixRegulier: null, url: `/api/files-raw/${path.basename(FICHIER)}`,
      marque: v.nom.replace(/\s+inc\.?$/i, ""),
    };
    const e = await prisma.productListing.findUnique({ where: { vendorId_sku: { vendorId: v.id, sku: l.code } }, select: { id: true } });
    if (e) { await prisma.productListing.update({ where: { id: e.id }, data }); maj++; } else { await prisma.productListing.create({ data: { ...data, vendorId: v.id, sku: l.code } }); crees++; }
  }
  console.log(`Écrit : ${crees} nouveau(x), ${maj} mis à jour.`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
