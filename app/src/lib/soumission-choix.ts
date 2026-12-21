import { TPS_RATE, TVQ_RATE } from "@/lib/taxes";
/**
 * Choix offerts au client, forfait et taxes d'une soumission.
 * Module NEUTRE : formulaire Soumission IA, actions serveur, PDF, DOCX, page publique
 * de signature et sa route. Il ne lit que les options, le forfait et les lignes du devis —
 * jamais l'estimation interne (coûts, multiplicateur).
 *
 * RÈGLE UNIQUE DES TAXES (celle de la route de signature) : TPS et TVQ calculées UNE fois
 * sur le total avant taxes du choix, arrondies au cent. Le PDF affiche donc exactement le
 * montant qui sera signé (avant : somme des taxes de chaque option → 23 826,66 $ au lieu
 * de 23 826,65 $ pour le forfait de Sainte-Croix).
 *
 * FORFAIT : un prix avant taxes pour un groupe d'options faites ensemble. Au devis, il
 * devient une ligne NÉGATIVE « Forfait (options 1, 2) — … » (= prix du forfait − somme des
 * options) : la facture issue des options signées vaut donc le prix du forfait. À la
 * signature, les choix sont EXCLUSIFS : le forfait, OU une option seule.
 */

export const TAUX_TPS = TPS_RATE;
export const TAUX_TVQ = TVQ_RATE;

/** Arrondi au cent — identique à la route de signature. */
export const r2 = (v: number) => Math.round(v * 100) / 100;

export interface Montants {
  ht: number;
  tps: number;
  tvq: number;
  ttc: number;
}

export function taxesSur(ht: number): Montants {
  const h = r2(ht);
  const tps = r2(h * TAUX_TPS);
  const tvq = r2(h * TAUX_TVQ);
  return { ht: h, tps, tvq, ttc: r2(h + tps + tvq) };
}

export function acompteSur(ttc: number, pct: number): number {
  return r2(ttc * (pct / 100));
}

/** Forfait saisi dans le brouillon (aiDraft.draft.forfait). */
export interface ForfaitSoumission {
  /** « Les deux projets » */
  titre: string;
  /** Numéros des options regroupées (au moins 2). */
  options: number[];
  /** Prix du forfait AVANT taxes. */
  ht: number;
  /** Paragraphe de la section « … en forfait » (vide → phrase standard). */
  texte?: string | null;
}

interface OptionMin {
  numero: number;
  titre: string;
  ht: number;
  /** Plan 24 : rôle à la signature (absent = déduit des descriptions). Recopié sur la ligne du devis. */
  role?: RoleOptionDevis | null;
  groupe?: string | null;
  requiert?: number[] | null;
  parDefaut?: boolean | null;
}

/** Plan 24 : rôle d'une option (même valeurs que l'enum Prisma RoleOption). */
export type RoleOptionDevis = "BASE" | "CHOIX" | "AJOUT";

/** Champs de rôle d'une ligne de devis tirée d'une option (vides pour la ligne du forfait). */
export interface RolesLigne {
  role: RoleOptionDevis | null;
  groupe: string | null;
  requiert: number[];
  parDefaut: boolean;
}

interface BrouillonMin {
  options: OptionMin[];
  forfait?: ForfaitSoumission | null;
  structure?: string;
}

export interface ChoixOffert {
  /** « forfait » ou « option-<n> » */
  cle: string;
  /** « Forfait · Les deux projets », « Projet 1 seul · Escalier » */
  libelle: string;
  /** Options comprises. */
  numeros: number[];
  forfait: boolean;
  montants: Montants;
}

/** « 53 160,00 $ » (format québécois, espaces insécables). */
const montantFr = (n: number) =>
  `${n < 0 ? "−" : ""}${Math.abs(n).toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0")}\u00a0$`;

const entier = (n: unknown) => typeof n === "number" && Number.isInteger(n);

/** Forfait valide du brouillon (options existantes, ≥ 2, prix > 0), sinon null. */
export function forfaitValide(d: BrouillonMin): ForfaitSoumission | null {
  const f = d.forfait;
  if (!f || !Array.isArray(f.options) || !(f.ht > 0)) return null;
  const existants = new Set(d.options.map((o) => o.numero));
  const nums = [...new Set(f.options.filter((n) => entier(n) && existants.has(n)))].sort((a, b) => a - b);
  if (nums.length < 2) return null;
  return { ...f, options: nums, ht: r2(f.ht) };
}

/** Erreur bloquante du forfait (null = pas de forfait, ou forfait correct). */
export function erreurForfait(d: BrouillonMin): string | null {
  const f = d.forfait;
  if (!f) return null;
  const v = forfaitValide(d);
  if (!v) return "Forfait : cochez au moins deux options et indiquez un prix avant taxes.";
  const somme = r2(d.options.filter((o) => v.options.includes(o.numero)).reduce((s, o) => s + o.ht, 0));
  if (v.ht >= somme) return `Forfait : le prix (${montantFr(v.ht)} avant taxes) doit être plus bas que les options faites séparément (${montantFr(somme)}).`;
  if (!f.titre?.trim()) return "Forfait : donnez-lui un titre (ex. « Les deux projets »).";
  return null;
}

/** Mot du document : « Projet » quand un forfait est offert, « Option » sinon. */
export function motOption(d: BrouillonMin): "Projet" | "Option" {
  return forfaitValide(d) ? "Projet" : "Option";
}

/** Choix offerts dans le document : chaque option seule, puis le forfait s'il existe. */
export function choixDuBrouillon(d: BrouillonMin): ChoixOffert[] {
  const mot = motOption(d);
  const seuls: ChoixOffert[] = d.options.map((o) => ({
    cle: `option-${o.numero}`,
    libelle: d.options.length > 1 ? `${mot} ${o.numero} seul · ${o.titre}` : o.titre,
    numeros: [o.numero],
    forfait: false,
    montants: taxesSur(o.ht),
  }));
  const f = forfaitValide(d);
  if (!f) return seuls;
  return [...seuls, { cle: "forfait", libelle: `Forfait · ${f.titre}`, numeros: f.options, forfait: true, montants: taxesSur(f.ht) }];
}

/** Économie du forfait, taxes incluses, par rapport aux options comprises faites séparément. */
export function economieForfait(d: BrouillonMin): number | null {
  const f = forfaitValide(d);
  if (!f) return null;
  const separes = d.options.filter((o) => f.options.includes(o.numero)).reduce((s, o) => s + taxesSur(o.ht).ttc, 0);
  return r2(separes - taxesSur(f.ht).ttc);
}

/**
 * Totaux du devis avant signature : le forfait s'il existe, sinon toutes les options
 * ensemble (devis à une option : cette option). Taxes calculées une fois.
 */
export function totauxDevis(d: BrouillonMin & { acomptePct: number }) {
  const f = forfaitValide(d);
  // Options au choix (3 gammes, structure « EXCLUSIVES ») : une seule sera retenue → on ne les additionne PAS ;
  // le devis porte le prix de l'option du milieu (Standard quand il y a 3 gammes) en attendant la signature.
  const auChoix = !f && d.structure === "EXCLUSIVES" && d.options.length > 1;
  const milieu = auChoix ? [...d.options].sort((a, b) => a.ht - b.ht)[Math.floor((d.options.length - 1) / 2)].ht : 0;
  const m = f ? taxesSur(f.ht) : auChoix ? taxesSur(milieu) : taxesSur(d.options.reduce((s, o) => s + o.ht, 0));
  const acompte = acompteSur(m.ttc, d.acomptePct);
  return { ...m, acompte, solde: r2(m.ttc - acompte) };
}

// ── Lignes du devis et choix à la signature (lus depuis les LIGNES seulement) ──────

const RX_OPTION = /^option\s*(\d+)\b/i;
/** Fin d'une ligne d'option de gamme : « Option 2 — Patio — Haut de gamme » (lib/estimate/gammes.ts). */
const RX_GAMME = /\s+—\s+(Économique|Standard|Haut de gamme)\s*$/i;
const RX_FORFAIT = /^forfait\s*\(\s*options?\s*([\d\s,et]+)\)/i;

/** Lignes du devis : une par option, plus la ligne négative du forfait. */
export function lignesDevis(d: BrouillonMin): ({ description: string; montant: number } & RolesLigne)[] {
  const lignes: ({ description: string; montant: number } & RolesLigne)[] = d.options.map((o) => ({
    description: `Option ${o.numero} — ${o.titre}`,
    montant: r2(o.ht),
    role: o.role ?? null,
    groupe: o.role === "CHOIX" ? (o.groupe?.trim() || "choix") : null,
    requiert: o.role === "AJOUT" && Array.isArray(o.requiert) ? o.requiert.filter((n) => Number.isInteger(n) && n !== o.numero) : [],
    parDefaut: !!o.parDefaut,
  }));
  const f = forfaitValide(d);
  if (f) {
    const somme = d.options.filter((o) => f.options.includes(o.numero)).reduce((s, o) => s + o.ht, 0);
    lignes.push({ description: `Forfait (options ${f.options.join(", ")}) — ${f.titre} : économie`, montant: r2(f.ht - somme), role: null, groupe: null, requiert: [], parDefaut: false });
  }
  return lignes;
}

export interface LigneDevis {
  id: string;
  description: string;
  montant: number;
}

export interface ChoixSignature {
  cle: string;
  libelle: string;
  ids: string[];
  montants: Montants;
}

export type ModeSignature =
  | { mode: "aucun" }
  /** Comportement d'avant : le client coche librement une ou plusieurs options. */
  | { mode: "libre"; options: LigneDevis[] }
  /** Forfait offert : UN choix parmi la liste (forfait, ou une option seule). */
  | { mode: "exclusif"; choix: ChoixSignature[] };

/**
 * Ce que la page publique propose, déduit des LIGNES du devis :
 * - une ligne « Forfait (options …) » négative + des lignes « Option N » → choix exclusifs ;
 * - plusieurs lignes « Option N » et rien d'autre → cases libres (inchangé) ;
 * - sinon → aucune sélection (devis simple).
 */
export function modeSignature(lignes: LigneDevis[]): ModeSignature {
  const options = lignes.filter((l) => RX_OPTION.test(l.description));
  const forfaits = lignes.filter((l) => RX_FORFAIT.test(l.description));
  if (forfaits.length === 1 && options.length >= 2 && options.length + 1 === lignes.length && forfaits[0].montant < 0) {
    const fl = forfaits[0];
    const nums = new Set((RX_FORFAIT.exec(fl.description)?.[1] ?? "").match(/\d+/g)?.map(Number) ?? []);
    const comprises = options.filter((o) => nums.has(Number(RX_OPTION.exec(o.description)?.[1])));
    if (comprises.length >= 2) {
      const titre = fl.description.split("—")[1]?.replace(/:\s*économie\s*$/i, "").trim() || "Forfait";
      const seuls: ChoixSignature[] = options.map((o) => ({
        cle: `option-${RX_OPTION.exec(o.description)?.[1]}`,
        libelle: `Projet ${RX_OPTION.exec(o.description)?.[1]} seul · ${o.description.split("—").slice(1).join("—").trim() || o.description}`,
        ids: [o.id],
        montants: taxesSur(o.montant),
      }));
      const ht = comprises.reduce((s, o) => s + o.montant, 0) + fl.montant;
      return {
        mode: "exclusif",
        choix: [{ cle: "forfait", libelle: `Forfait · ${titre}`, ids: [...comprises.map((o) => o.id), fl.id], montants: taxesSur(ht) }, ...seuls],
      };
    }
  }
  // 3 gammes : toutes les lignes sont des options de gammes DIFFÉRENTES → UN seul choix (jamais deux gammes signées).
  if (lignes.length > 1 && options.length === lignes.length && forfaits.length === 0) {
    const gammes = options.map((o) => RX_GAMME.exec(o.description)?.[1]?.toLowerCase() ?? null);
    if (gammes.every((g) => g !== null) && new Set(gammes).size === gammes.length) {
      return {
        mode: "exclusif",
        choix: options.map((o) => ({
          cle: `option-${RX_OPTION.exec(o.description)?.[1]}`,
          libelle: o.description.split("—").slice(1).join("—").trim() || o.description,
          ids: [o.id],
          montants: taxesSur(o.montant),
        })),
      };
    }
  }
  if (lignes.length > 1 && options.length === lignes.length) return { mode: "libre", options: lignes };
  return { mode: "aucun" };
}

/**
 * Valide les lignes cochées par le client. Mode exclusif : l'ensemble doit être EXACTEMENT
 * celui d'un choix offert (ni le forfait seul, ni un mélange). Mode libre : au moins une
 * option. Renvoie les ids retenus, ou un message d'erreur en français.
 */
export function validerChoixSignature(lignes: LigneDevis[], ids: string[]): { ids: string[] } | { erreur: string } {
  const m = modeSignature(lignes);
  const demandes = new Set(ids);
  if (m.mode === "exclusif") {
    const c = m.choix.find((x) => x.ids.length === demandes.size && x.ids.every((id) => demandes.has(id)));
    return c ? { ids: c.ids } : { erreur: "Choisissez une seule des possibilités offertes." };
  }
  const valides = lignes.filter((l) => demandes.has(l.id)).map((l) => l.id);
  return valides.length ? { ids: valides } : { erreur: "Choisissez au moins une option." };
}
