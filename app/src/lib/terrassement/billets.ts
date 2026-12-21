/**
 * L9-09 (vague 22) — Billets de transport et de pesée (carrière, site de dépôt) : logique PURE (module neutre).
 *
 * Saisie : à la main, ou préremplie depuis un reçu déjà lu par le Scanner (aucune nouvelle lecture IA, aucun nouveau
 * fournisseur) ; la photo est un document déjà téléversé. Rapprochement : PROPOSE les billets non rapprochés du même
 * fournisseur et de la période d'une facture fournisseur, avec l'écart tonnes facturées / tonnes des billets ; le lien
 * billet → facture ne crée AUCUNE écriture comptable. Aucun prix n'est lu ni gardé sur un billet.
 */
export const SENS_BILLET = ["ENTRANT", "SORTANT"] as const;
export type SensBillet = (typeof SENS_BILLET)[number];
export const STATUTS_BILLET = ["A_CONFIRMER", "CONFIRME", "RAPPROCHE"] as const;
export type StatutBillet = (typeof STATUTS_BILLET)[number];
export const LIBELLE_STATUT_BILLET: Record<StatutBillet, string> = { A_CONFIRMER: "À confirmer", CONFIRME: "Confirmé", RAPPROCHE: "Rapproché" };

/** Fenêtre des billets proposés pour une facture : du jour de la facture jusqu'à ce nombre de jours avant. */
export const JOURS_FENETRE_FACTURE = 45;
/** Écart signalé au-delà de ce nombre de tonnes ET de ce pourcentage. */
export const ECART_TONNES_MIN = 0.5;
export const ECART_POURCENT_MIN = 2;

const arrondi3 = (n: number) => Math.round(n * 1000) / 1000;
const jours = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
const jourValide = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
const texte = (v: unknown, max = 120): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

export interface EntreeBillet {
  date?: string;
  numero?: string | null;
  vendorId?: string | null;
  materiau?: string | null;
  tonnes?: number | string | null;
  m3?: number | string | null;
  provenance?: string | null;
  destination?: string | null;
  sens?: string;
  bordereauTraces?: string | null;
  documentId?: string | null;
  note?: string | null;
}

export interface BilletNormalise {
  date: string;
  numero: string | null;
  vendorId: string | null;
  materiau: string | null;
  tonnes: number | null;
  m3: number | null;
  provenance: string | null;
  destination: string | null;
  sens: SensBillet;
  bordereauTraces: string | null;
  documentId: string | null;
  note: string | null;
}

function quantite(v: unknown): { ok: true; n: number | null } | { ok: false } {
  if (v === null || v === undefined || v === "") return { ok: true, n: null };
  const n = typeof v === "number" ? v : Number(String(v).replace(",", ".").replace(/\s/g, ""));
  if (!Number.isFinite(n) || n < 0 || n > 10_000) return { ok: false };
  return { ok: true, n: arrondi3(n) };
}

/** Valide et nettoie un billet (`base` = billet existant : les champs absents le gardent ; null ou "" efface). */
export function normaliserBillet(e: EntreeBillet, base?: BilletNormalise): { ok: true; b: BilletNormalise } | { ok: false; error: string } {
  const pris = <K extends keyof EntreeBillet>(k: K): unknown => (e[k] !== undefined ? e[k] : base ? (base as unknown as Record<string, unknown>)[k] : undefined);
  const date = texte(pris("date"), 10);
  if (!date || !jourValide(date)) return { ok: false, error: "Date du billet requise (AAAA-MM-JJ)." };
  const sens = (pris("sens") ?? "ENTRANT") as string;
  if (!(SENS_BILLET as readonly string[]).includes(sens)) return { ok: false, error: "Sens : ENTRANT (livré au chantier) ou SORTANT (sorti du chantier)." };
  const t = quantite(pris("tonnes"));
  const v = quantite(pris("m3"));
  if (!t.ok || !v.ok) return { ok: false, error: "Tonnes et m³ : un nombre positif." };
  return {
    ok: true,
    b: {
      date, sens: sens as SensBillet, tonnes: t.n, m3: v.n,
      numero: texte(pris("numero"), 60), vendorId: texte(pris("vendorId"), 64), materiau: texte(pris("materiau")),
      provenance: texte(pris("provenance")), destination: texte(pris("destination")), bordereauTraces: texte(pris("bordereauTraces"), 60),
      documentId: texte(pris("documentId"), 64), note: texte(pris("note"), 300),
    },
  };
}

export interface BilletPur {
  id: string;
  date: string;
  vendorId: string | null;
  materiau: string | null;
  tonnes: number | null;
  m3: number | null;
  sens: SensBillet;
  statut: StatutBillet;
  billId: string | null;
  bordereauTraces?: string | null;
  numero?: string | null;
}

export interface TotalMateriau {
  materiau: string;
  sens: SensBillet;
  nb: number;
  tonnes: number;
  m3: number;
}

/** Totaux par matériau et par sens (matériau vide = « Sans matériau »), triés par tonnes décroissantes. */
export function totauxParMateriau(billets: BilletPur[]): TotalMateriau[] {
  const m = new Map<string, TotalMateriau>();
  for (const b of billets) {
    const materiau = b.materiau?.trim() || "Sans matériau";
    const cle = `${b.sens}|${materiau.toLowerCase()}`;
    const t = m.get(cle) ?? { materiau, sens: b.sens, nb: 0, tonnes: 0, m3: 0 };
    t.nb += 1;
    t.tonnes = arrondi3(t.tonnes + (b.tonnes ?? 0));
    t.m3 = arrondi3(t.m3 + (b.m3 ?? 0));
    m.set(cle, t);
  }
  return [...m.values()].sort((a, b) => b.tonnes - a.tonnes || a.materiau.localeCompare(b.materiau));
}

/** Billets à signaler : SORTANT sans bordereau Traces Québec quand le projet a des sols contaminés. */
export function billetsSansBordereau(billets: BilletPur[], solsContamines: boolean): string[] {
  if (!solsContamines) return [];
  return billets.filter((b) => b.sens === "SORTANT" && !(b.bordereauTraces ?? "").trim()).map((b) => b.id);
}

/** Ligne de facture dont la quantité est en tonnes (unité dans la description : t, tm, tonne(s), tonnes métriques). */
export const ligneEnTonnes = (description: string) => /(^|[\s(\-/])(t|tm|t\.m\.|tonnes?|tonnes? m[ée]triques?)(\s|[).,/]|$)/i.test(description);

export interface FacturePourRapprochement {
  vendorId: string;
  /** Jour de la facture (AAAA-MM-JJ). */
  date: string;
  lignes: { description: string; quantite: number }[];
}

export interface PropositionRapprochement {
  billetIds: string[];
  tonnesBillets: number;
  /** null : aucune ligne de la facture n'est en tonnes (écart non calculable). */
  tonnesFacturees: number | null;
  ecartTonnes: number | null;
  ecartPourcent: number | null;
  /** Écart au-delà de ECART_TONNES_MIN ET de ECART_POURCENT_MIN. */
  ecartSignale: boolean;
}

/** Billets candidats : même fournisseur, non rapprochés, datés dans la fenêtre de la facture. */
export function billetsCandidats(f: FacturePourRapprochement, billets: BilletPur[]): BilletPur[] {
  return billets
    .filter((b) => b.vendorId === f.vendorId && !b.billId && b.statut !== "RAPPROCHE")
    .filter((b) => b.date <= f.date && jours(b.date, f.date) <= JOURS_FENETRE_FACTURE)
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** Écart entre les tonnes facturées et celles des billets choisis (aucune écriture : un calcul à montrer). */
export function ecartRapprochement(f: FacturePourRapprochement, choisis: BilletPur[]): PropositionRapprochement {
  const tonnesBillets = arrondi3(choisis.reduce((s, b) => s + (b.tonnes ?? 0), 0));
  const lignesT = f.lignes.filter((l) => ligneEnTonnes(l.description));
  const tonnesFacturees = lignesT.length ? arrondi3(lignesT.reduce((s, l) => s + l.quantite, 0)) : null;
  const ecartTonnes = tonnesFacturees === null ? null : arrondi3(tonnesFacturees - tonnesBillets);
  const ecartPourcent = ecartTonnes === null ? null : tonnesBillets > 0 ? Math.round((ecartTonnes / tonnesBillets) * 1000) / 10 : tonnesFacturees ? 100 : 0;
  const ecartSignale = ecartTonnes !== null && Math.abs(ecartTonnes) > ECART_TONNES_MIN && Math.abs(ecartPourcent ?? 0) > ECART_POURCENT_MIN;
  return { billetIds: choisis.map((b) => b.id), tonnesBillets, tonnesFacturees, ecartTonnes, ecartPourcent, ecartSignale };
}

/** Proposition complète pour une facture : tous les candidats, et l'écart s'ils sont tous cochés. */
export function proposerRapprochement(f: FacturePourRapprochement, billets: BilletPur[]): PropositionRapprochement {
  return ecartRapprochement(f, billetsCandidats(f, billets));
}

/** Champs SANS PRIX d'une lecture du Scanner (LectureRecu) utiles à un billet. */
export interface LecturePourBillet {
  fournisseur?: string | null;
  date?: string | null;
  numeroPiece?: string | null;
  lignes?: { description?: string | null; quantite?: number | null }[] | null;
}

/** Préremplit un billet depuis la lecture d'un reçu du Scanner : numéro, date, matériau et tonnes de la 1re ligne en
 *  tonnes (sinon la 1re ligne, sans quantité). Les montants ne sont jamais repris. */
export function billetDepuisLecture(l: LecturePourBillet): { entree: EntreeBillet; lecture: LecturePourBillet } {
  const lignes = (l.lignes ?? []).filter((x) => x && (x.description ?? "").trim());
  const enT = lignes.find((x) => ligneEnTonnes(x.description ?? ""));
  const ligne = enT ?? lignes[0];
  const entree: EntreeBillet = {
    ...(l.date && jourValide(l.date) ? { date: l.date } : {}),
    numero: l.numeroPiece ?? null,
    materiau: ligne?.description?.trim().slice(0, 120) ?? null,
    tonnes: enT && typeof enT.quantite === "number" ? enT.quantite : null,
  };
  const lecture: LecturePourBillet = {
    fournisseur: l.fournisseur ?? null, date: l.date ?? null, numeroPiece: l.numeroPiece ?? null,
    lignes: lignes.map((x) => ({ description: x.description ?? null, quantite: x.quantite ?? null })),
  };
  return { entree, lecture };
}
