/**
 * 3 gammes d'une option (plan 12, 11d.2) — code PUR. Une option « Standard » est copiée en « Économique » et
 * « Haut de gamme » : mêmes travaux et mêmes mesures, seuls les matériaux choisis (paramètres de type « materiau »)
 * changent. Les 3 options partagent un `groupeGamme` : ce sont des CHOIX (le client en retient une), jamais additionnées.
 */
import type { Parametre } from "./types";

export const GAMMES = ["ECONOMIQUE", "STANDARD", "HAUT_DE_GAMME"] as const;
export type Gamme = (typeof GAMMES)[number];
export const NOM_GAMME: Record<Gamme, string> = { ECONOMIQUE: "Économique", STANDARD: "Standard", HAUT_DE_GAMME: "Haut de gamme" };
export const estGamme = (g: unknown): g is Gamme => typeof g === "string" && (GAMMES as readonly string[]).includes(g);

const RX_SUFFIXE = /\s+—\s+(Économique|Standard|Haut de gamme)\s*$/i;
/** « Patio 400 pi² — Standard » → « Patio 400 pi² ». */
export const titreSansGamme = (titre: string) => titre.replace(RX_SUFFIXE, "").trim();
export const titreAvecGamme = (titre: string, g: Gamme) => `${titreSansGamme(titre)} — ${NOM_GAMME[g]}`;
/** Gamme lue à la fin d'un titre ou d'une ligne de devis (« Option 2 — Patio — Haut de gamme »), sinon null. */
export function gammeDuTitre(texte: string): Gamme | null {
  const m = RX_SUFFIXE.exec(texte);
  if (!m) return null;
  const n = m[1].toLowerCase();
  return n.startsWith("éco") ? "ECONOMIQUE" : n.startsWith("standard") ? "STANDARD" : "HAUT_DE_GAMME";
}

export interface MateriauChoix { code: string; nom: string; categorie: string }
/** Choix gardés d'une fois à l'autre, par recette et paramètre (AppSetting « gammes:<recette>:<paramètre> »). */
export type MemoGammes = Record<string, { eco?: string; haut?: string }>;
export const cleMemo = (assemblyCode: string, cle: string) => `gammes:${assemblyCode}:${cle}`;

/**
 * Matériaux proposés pour les gammes Économique et Haut de gamme d'un paramètre « materiau » :
 * 1. le dernier choix gardé pour cette recette (s'il existe encore) ;
 * 2. la grille « X_ECO / X_MOY / X_SUP » quand le matériau courant en fait partie ;
 * 3. sinon le matériau courant (rien n'est inventé : à choisir à l'écran).
 */
export function proposerGammes(assemblyCode: string, p: Extract<Parametre, { type: "materiau" }>, courant: string, materiaux: MateriauChoix[], memo: MemoGammes): { eco: string; haut: string } {
  const existe = (c: string | undefined) => !!c && materiaux.some((m) => m.code === c && (!p.categorie || m.categorie === p.categorie));
  const garde = memo[cleMemo(assemblyCode, p.cle)];
  const grille = /^(.+)_(ECO|MOY|SUP)$/.exec(courant);
  const deGrille = (suffixe: string) => (grille && existe(`${grille[1]}_${suffixe}`) ? `${grille[1]}_${suffixe}` : undefined);
  return {
    eco: existe(garde?.eco) ? garde!.eco! : deGrille("ECO") ?? courant,
    haut: existe(garde?.haut) ? garde!.haut! : deGrille("SUP") ?? courant,
  };
}

/** Mesures d'une ligne pour une gamme : les paramètres « materiau » remplacés par le matériau choisi. */
export function mesuresPourGamme(mesures: Record<string, number | string | boolean>, remplacements: Record<string, string>): Record<string, number | string | boolean> {
  const m = { ...mesures };
  for (const [cle, code] of Object.entries(remplacements)) if (code) m[cle] = code;
  return m;
}

/**
 * Fourchette de prix d'une estimation avec gammes : les options sans groupe (ou le forfait) s'additionnent ;
 * dans chaque groupe de gammes, une seule option sera retenue → minimum et maximum.
 */
export function fourchettePrix(options: { numero: number; groupeGamme?: string | null; prix: number }[], forfait: { options: number[]; prixForfait: number } | null): { min: number; max: number } {
  const libres = options.filter((o) => !o.groupeGamme);
  const base = forfait ? forfait.prixForfait + libres.filter((o) => !forfait.options.includes(o.numero)).reduce((s, o) => s + o.prix, 0) : libres.reduce((s, o) => s + o.prix, 0);
  const groupes = new Map<string, number[]>();
  for (const o of options) if (o.groupeGamme) groupes.set(o.groupeGamme, [...(groupes.get(o.groupeGamme) ?? []), o.prix]);
  let min = base, max = base;
  for (const prix of groupes.values()) { min += Math.min(...prix); max += Math.max(...prix); }
  const r2 = (x: number) => Math.round(x * 100) / 100;
  return { min: r2(min), max: r2(max) };
}
