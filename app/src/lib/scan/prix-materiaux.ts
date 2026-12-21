/**
 * Scanner de factures — les LIGNES lues sur une facture de matériaux alimentent l'historique de prix de l'estimateur
 * (VendorPrice source FACTURE, rang 1 — R49). Prix INTERNES (coût) : jamais montrés au client, aucun effet sur le calcul
 * du prix vendu autre que le coût du matériau retenu par le moteur au prochain calcul.
 *
 * Correspondance ligne → matériau : SÛRE seulement, jamais devinée par l'IA.
 *  - « sure »     : code du produit (SKU) d'un produit du MÊME fournisseur relié au matériau (MaterialProductLink), ou
 *                   même ligne (nom normalisé) déjà enregistrée pour ce matériau chez ce fournisseur, ou nom normalisé
 *                   identique au nom du produit relié (facteur de conversion connu) ;
 *  - « probable » : nom normalisé identique au NOM DU MATÉRIAU (unité de la facture non vérifiée : case décochée).
 *  Deux matériaux différents au même niveau = ambigu = rien proposé.
 *
 * Écriture (`enregistrerPrix`) : mêmes règles que les autres chemins (bibliothèque, MCP enregistrer_prix_materiau,
 * demandes de prix) : un NOUVEAU VendorPrice daté (valideDu = date de la facture, valideAu null), l'ancien reste dans
 * l'historique ; le moteur retient le meilleur rang puis le plus récent (prixRetenu). Aucun chemin existant ne ferme le
 * prix précédent : on ne le fait pas non plus. Une même ligne déjà enregistrée (même matériau, fournisseur, jour, prix)
 * n'est pas réécrite.
 *
 * `db` = client de l'organisation (prismaPourOrg / tx enveloppé).
 */
import type { Prisma } from "@prisma/client";
import { jetons } from "@/lib/catalogue/correspondance";
import { RANG_SOURCE } from "@/lib/estimate/charger";
import { prixRetenu } from "@/lib/estimate/engine";
import type { LectureRecu, LigneRecu } from "./types";
import type { ConfiancePrix, PrixPropose } from "./prix-materiaux-commun";

type Db = Prisma.TransactionClient;

export { ECART_ALERTE_PCT, cocheeParDefaut, type ConfiancePrix, type PrixPropose } from "./prix-materiaux-commun";

export interface ChoixPrix {
  materialId: string;
  prixUnitaire: number;
  /** Ligne de la facture (gardée dans la note : sert à reconnaître la même ligne la prochaine fois). */
  ligne?: LigneRecu | null;
}

// ── Code PUR ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Clé comparable d'un libellé : mots significatifs triés (lib/catalogue/correspondance.ts). « 2x4x8 SPF » = « SPF 2x4x8 ». */
export function cleNom(s: string | null | undefined): string {
  return jetons(s ?? "").sort().join(" ");
}

/** Le code produit (SKU) figure-t-il comme mot entier dans la description ? Codes de moins de 4 caractères ignorés. */
export function contientCode(description: string, sku: string | null | undefined): boolean {
  const c = (sku ?? "").trim().toLowerCase().replace(/^0+(?=\d)/, "");
  if (c.length < 4) return false;
  const mots = description.toLowerCase().split(/[^a-z0-9-]+/).filter(Boolean).map((m) => m.replace(/^0+(?=\d)/, ""));
  return mots.includes(c);
}

export function ecartPct(nouveau: number, actuel: number | null): number | null {
  if (actuel == null || !(actuel > 0)) return null;
  return Math.round(((nouveau - actuel) / actuel) * 1000) / 10;
}

/** Produit du fournisseur relié à un matériau de l'organisation. */
export interface LienProduit {
  materialId: string;
  materialNom: string;
  unite: string;
  sku: string | null;
  nomProduit: string;
  /** Unités du matériau dans UNE unité vendue (null = 1). */
  facteur: number | null;
}
/** Ligne déjà enregistrée pour ce fournisseur (note d'un VendorPrice FACTURE). */
export interface LigneConnue {
  cle: string;
  materialId: string;
  materialNom: string;
  unite: string;
  /** Prix facturé ÷ prix par unité du matériau, quand la note permet de le retrouver. */
  facteur: number | null;
}
export interface MateriauNom {
  id: string;
  nom: string;
  unite: string;
}

export interface Correspondance {
  materialId: string;
  materialNom: string;
  unite: string;
  facteur: number;
  confiance: ConfiancePrix;
  raison: string;
}

/** Un seul matériau distinct parmi les candidats, sinon null (ambigu ou rien). */
function unique<T extends { materialId: string }>(c: T[]): T | null {
  return c.length > 0 && new Set(c.map((x) => x.materialId)).size === 1 ? c[0] : null;
}
const fac = (f: number | null | undefined) => (f != null && Number.isFinite(f) && f > 0 ? f : 1);

/** Correspondance SÛRE d'une ligne, par ordre de certitude ; null = rien de sûr (jamais de devinette). */
export function correspondre(ligne: LigneRecu, c: { liens: LienProduit[]; connues: LigneConnue[]; materiaux: MateriauNom[] }): Correspondance | null {
  const desc = ligne.description ?? "";
  const cle = cleNom(desc);
  const parCode = unique(c.liens.filter((l) => contientCode(desc, l.sku)));
  if (parCode) return { materialId: parCode.materialId, materialNom: parCode.materialNom, unite: parCode.unite, facteur: fac(parCode.facteur), confiance: "sure", raison: `code produit ${parCode.sku}` };
  if (!cle) return null;
  const connue = unique(c.connues.filter((l) => l.cle === cle));
  if (connue) return { materialId: connue.materialId, materialNom: connue.materialNom, unite: connue.unite, facteur: fac(connue.facteur), confiance: "sure", raison: "ligne déjà associée à ce matériau chez ce fournisseur" };
  const parProduit = unique(c.liens.filter((l) => cleNom(l.nomProduit) === cle));
  if (parProduit) return { materialId: parProduit.materialId, materialNom: parProduit.materialNom, unite: parProduit.unite, facteur: fac(parProduit.facteur), confiance: "sure", raison: "même nom que le produit relié" };
  const parNom = unique(c.materiaux.filter((m) => cleNom(m.nom) === cle).map((m) => ({ ...m, materialId: m.id })));
  if (parNom) return { materialId: parNom.id, materialNom: parNom.nom, unite: parNom.unite, facteur: 1, confiance: "probable", raison: "même nom que le matériau (unité à vérifier)" };
  return null;
}

/** Note d'un prix de facture : le libellé entre « » et le prix facturé servent à reconnaître la ligne la prochaine fois. */
export function noteFacture(refPiece: string | null, date: string, ligne: LigneRecu | null | undefined): string {
  const base = `Facture ${refPiece?.trim() || "sans numéro"} du ${date} (scanner)`;
  if (!ligne?.description?.trim()) return base.slice(0, 300);
  const pu = ligne.prixUnitaire != null ? ` à ${Math.round(ligne.prixUnitaire * 10000) / 10000} $ l'unité facturée` : "";
  return `${base} — « ${ligne.description.trim().slice(0, 180)} »${pu}`.slice(0, 300);
}

/** Relit une note écrite par `noteFacture` : libellé et prix facturé (null si absents). */
export function lireNoteFacture(note: string | null | undefined): { libelle: string; prixFacture: number | null } | null {
  const m = (note ?? "").match(/« (.+?) »(?: à ([\d.]+) \$ l'unité facturée)?/);
  if (!m) return null;
  const p = m[2] != null ? Number(m[2]) : NaN;
  return { libelle: m[1], prixFacture: Number.isFinite(p) && p > 0 ? p : null };
}

const r4 = (n: number) => Math.round(n * 10000) / 10000;

// ── Base ────────────────────────────────────────────────────────────────────────────────────────────────────────────

const jourDate = (jour: string) => new Date(`${jour}T00:00:00.000Z`);
const JOUR = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Propositions de prix pour les lignes d'une facture de `vendorId` datée `date` (AAAA-MM-JJ). Seules les lignes avec
 * quantité et prix unitaire positifs sont considérées ; une proposition par matériau (la ligne la plus grosse).
 */
export async function proposerPrix(db: Db, o: { vendorId: string; date: string; lignes: LigneRecu[] }): Promise<PrixPropose[]> {
  const lignes = (Array.isArray(o.lignes) ? o.lignes : []).filter(
    (l) => l && typeof l.description === "string" && l.quantite != null && l.quantite > 0 && l.prixUnitaire != null && Number.isFinite(l.prixUnitaire) && l.prixUnitaire > 0,
  );
  if (!o.vendorId || lignes.length === 0) return [];
  const jour = JOUR.test(o.date ?? "") ? o.date : new Date().toISOString().slice(0, 10);

  const [liensBruts, factures, materiaux] = await Promise.all([
    db.materialProductLink.findMany({
      where: { productListing: { vendorId: o.vendorId }, material: { actif: true } },
      select: { materialId: true, facteurConversion: true, material: { select: { nom: true, unite: true } }, productListing: { select: { sku: true, nomProduit: true } } },
    }),
    db.vendorPrice.findMany({
      where: { vendorId: o.vendorId, source: "FACTURE", note: { contains: "« " }, material: { actif: true } },
      orderBy: { createdAt: "desc" },
      take: 500,
      select: { materialId: true, prixUnitaire: true, note: true, material: { select: { nom: true, unite: true } } },
    }),
    db.material.findMany({ where: { actif: true }, select: { id: true, nom: true, unite: true } }),
  ]);
  const liens: LienProduit[] = liensBruts.map((l) => ({
    materialId: l.materialId, materialNom: l.material.nom, unite: l.material.unite, sku: l.productListing.sku, nomProduit: l.productListing.nomProduit,
    facteur: l.facteurConversion != null ? Number(l.facteurConversion) : null,
  }));
  // Lignes déjà vues : la plus récente par libellé (une ligne réassociée à un autre matériau suit le dernier choix).
  const connues: LigneConnue[] = [];
  const vues = new Set<string>();
  for (const f of factures) {
    const n = lireNoteFacture(f.note);
    const cle = n ? cleNom(n.libelle) : "";
    if (!cle || vues.has(cle)) continue;
    vues.add(cle);
    const pu = Number(f.prixUnitaire);
    connues.push({ cle, materialId: f.materialId, materialNom: f.material.nom, unite: f.material.unite, facteur: n?.prixFacture != null && pu > 0 ? n.prixFacture / pu : null });
  }

  const parMateriau = new Map<string, { ligne: LigneRecu; c: Correspondance }>();
  for (const ligne of lignes) {
    const c = correspondre(ligne, { liens, connues, materiaux });
    if (!c) continue;
    const deja = parMateriau.get(c.materialId);
    const poids = (l: LigneRecu) => Math.abs(l.montant ?? (l.quantite ?? 0) * (l.prixUnitaire ?? 0));
    if (!deja || (c.confiance === "sure" && deja.c.confiance === "probable") || (c.confiance === deja.c.confiance && poids(ligne) > poids(deja.ligne))) {
      parMateriau.set(c.materialId, { ligne, c });
    }
  }
  if (parMateriau.size === 0) return [];

  const ids = [...parMateriau.keys()];
  const maintenant = new Date();
  const prix = await db.vendorPrice.findMany({
    where: { materialId: { in: ids }, OR: [{ valideAu: null }, { valideAu: { gte: maintenant } }] },
    select: { materialId: true, vendorId: true, prixUnitaire: true, rangSource: true, source: true, valideDu: true },
  });

  const res: PrixPropose[] = [];
  for (const [materialId, { ligne, c }] of parMateriau) {
    const prixUnitaire = r4(ligne.prixUnitaire! / c.facteur);
    const duMat = prix.filter((p) => p.materialId === materialId).map((p) => ({
      vendorId: p.vendorId ?? "GRILLE", vendorNom: "", prixUnitaire: Number(p.prixUnitaire), date: p.valideDu.toISOString().slice(0, 10), rangSource: p.rangSource, source: p.source,
    }));
    const chezLui = duMat.filter((p) => p.vendorId === o.vendorId);
    const actuel = prixRetenu(chezLui.length ? chezLui : duMat.filter((p) => p.source !== "ESTIME_IA").length ? duMat.filter((p) => p.source !== "ESTIME_IA") : duMat);
    const dejaEnregistre = chezLui.some((p) => p.source === "FACTURE" && p.date === jour && Math.abs(p.prixUnitaire - prixUnitaire) < 0.00005);
    res.push({
      ligne, materialId, materialNom: c.materialNom, unite: c.unite, prixUnitaire,
      prixActuel: actuel ? actuel.prixUnitaire : null, ecartPct: ecartPct(prixUnitaire, actuel?.prixUnitaire ?? null),
      confiance: c.confiance, raison: c.raison, dejaEnregistre,
    });
  }
  return res.sort((a, b) => a.materialNom.localeCompare(b.materialNom, "fr"));
}

/** Reçu de la file (id seul) ou { recuScanId } / { expenseId }. */
export type RefFacture = string | { recuScanId?: string | null; expenseId?: string | null };

export interface SourceFacture {
  vendorId: string;
  fournisseur: string;
  /** AAAA-MM-JJ */
  date: string;
  lignes: LigneRecu[];
  refPiece: string | null;
  /** Numéro CRM (DEP- / FF-). */
  numero: string;
}

const lignesDe = (j: unknown): LigneRecu[] => {
  const l = (j as Partial<LectureRecu> | null)?.lignes;
  return Array.isArray(l) ? l : [];
};

/** Facture ENREGISTRÉE (élément de file ou dépense) → fournisseur, date, lignes lues ; sinon message clair. */
export async function sourceFacture(db: Db, ref: RefFacture): Promise<{ ok: true; s: SourceFacture } | { ok: false; error: string }> {
  const r = typeof ref === "string" ? { recuScanId: ref, expenseId: null } : ref ?? {};
  let lignes: LigneRecu[] = [];
  let expenseId = typeof r.expenseId === "string" ? r.expenseId.trim() || null : null;
  let billId: string | null = null;
  const recuScanId = typeof r.recuScanId === "string" ? r.recuScanId.trim() : "";
  if (recuScanId) {
    const recu = await db.recuScan.findUnique({ where: { id: recuScanId }, select: { statut: true, lecture: true, expenseId: true, billId: true } });
    if (!recu) return { ok: false, error: "Reçu introuvable dans la file." };
    if (recu.statut !== "ENREGISTRE") return { ok: false, error: "Ce reçu n'est pas encore enregistré : validez-le d'abord." };
    lignes = lignesDe(recu.lecture);
    expenseId = recu.expenseId;
    billId = recu.billId;
  }
  const jourDe = (d: Date) => d.toISOString().slice(0, 10);
  if (expenseId) {
    const e = await db.expense.findUnique({ where: { id: expenseId }, select: { numero: true, vendorId: true, date: true, numeroPiece: true, scanDonnees: true, vendor: { select: { nom: true } } } });
    if (!e) return { ok: false, error: "Dépense introuvable." };
    if (!e.vendorId) return { ok: false, error: "Cette dépense n'est reliée à aucun fournisseur : impossible de savoir chez qui ce prix s'applique." };
    if (!lignes.length) lignes = lignesDe(e.scanDonnees);
    return { ok: true, s: { vendorId: e.vendorId, fournisseur: e.vendor?.nom ?? "", date: jourDe(e.date), lignes, refPiece: e.numeroPiece, numero: e.numero } };
  }
  if (billId) {
    const b = await db.bill.findUnique({ where: { id: billId }, select: { numero: true, vendorId: true, date: true, numeroFournisseur: true, scanDonnees: true, vendor: { select: { nom: true } } } });
    if (!b) return { ok: false, error: "Facture fournisseur introuvable." };
    if (!lignes.length) lignes = lignesDe(b.scanDonnees);
    return { ok: true, s: { vendorId: b.vendorId, fournisseur: b.vendor.nom, date: jourDe(b.date), lignes, refPiece: b.numeroFournisseur, numero: b.numero } };
  }
  return { ok: false, error: "Reçu ou dépense requis." };
}

/**
 * Écrit les prix choisis : un VendorPrice FACTURE (rang 1) par matériau, valide dès la date de la facture. Matériau et
 * fournisseur vérifiés dans l'organisation ; prix ≤ 0 refusé ; un prix identique déjà enregistré pour ce jour est sauté.
 * Renvoie le nombre de prix écrits.
 */
export async function enregistrerPrix(
  tx: Db,
  o: { organizationId: string; vendorId: string; date: string; choix: ChoixPrix[]; refPiece: string | null },
): Promise<{ ecrits: number; sautes: number }> {
  if (!JOUR.test(o.date ?? "")) throw new Error("Date de la facture invalide (AAAA-MM-JJ).");
  const vendor = await tx.vendor.findUnique({ where: { id: o.vendorId }, select: { id: true } });
  if (!vendor) throw new Error("Fournisseur introuvable.");
  const valideDu = jourDate(o.date);
  let ecrits = 0;
  let sautes = 0;
  const vus = new Set<string>();
  for (const ch of o.choix ?? []) {
    if (!ch?.materialId || vus.has(ch.materialId)) continue;
    vus.add(ch.materialId);
    const prix = r4(Number(ch.prixUnitaire));
    if (!(prix > 0 && prix < 1e6)) throw new Error("Prix unitaire invalide (doit être positif).");
    const mat = await tx.material.findUnique({ where: { id: ch.materialId }, select: { id: true } });
    if (!mat) throw new Error("Matériau introuvable : rafraîchissez la page.");
    const existant = await tx.vendorPrice.findFirst({
      where: { materialId: mat.id, vendorId: vendor.id, source: "FACTURE", valideDu, prixUnitaire: prix },
      select: { id: true },
    });
    if (existant) {
      sautes++;
      continue;
    }
    await tx.vendorPrice.create({
      data: {
        organizationId: o.organizationId, materialId: mat.id, vendorId: vendor.id, prixUnitaire: prix, valideDu,
        source: "FACTURE", rangSource: RANG_SOURCE.FACTURE ?? 1, note: noteFacture(o.refPiece, o.date, ch.ligne),
      },
    });
    ecrits++;
  }
  return { ecrits, sautes };
}
