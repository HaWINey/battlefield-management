/**
 * Demande de prix d'UN projet aux sous-traitants (parcours matériaux, lot 4) — code PUR (testé).
 * Regroupe les travaux d'une estimation par spécialité de sous-traitant (recette → spécialités), avec les quantités
 * et les matériaux choisis, et prépare le devis technique proposé (modifiable par l'admin avant l'envoi).
 *
 * Règle de l'admin (2026-11-21) : le sous-traitant voit le SECTEUR, les photos, les mesures et le devis de ce qu'il doit
 * faire, JAMAIS les infos du client (nom, téléphone, courriel, adresse). `infosClientTrouvees` sert de garde-fou à l'envoi.
 */
import type { AjustementOption, Parametre } from "@/lib/estimate/types";
import { demandePrixPossible } from "./articles-prix";
import { normaliserSpecialite, type Specialite } from "./specialites";

/** Recettes de l'estimateur → spécialités qui peuvent faire ces travaux. Absente = travaux faits par l'équipe. */
export const SPECIALITES_PAR_RECETTE: Record<string, Specialite[]> = {
  CERAMIQUE_DOUCHE: ["Céramique / carrelage"],
  CERAMIQUE_PLANCHER: ["Céramique / carrelage"],
  CLOISON_GYPSE: ["Gypse / tirage de joints"],
  GYPSE_JOINTS_PEINTURE: ["Gypse / tirage de joints"],
  PLAFOND_GYPSE: ["Gypse / tirage de joints"],
  FINITION_SOUS_SOL: ["Gypse / tirage de joints", "Plancher"],
  COMPTOIR_QUARTZ: ["Comptoirs"],
  ELECTRICITE_CUISINE: ["Électricien"],
  PLOMBERIE_CUISINE: ["Plombier"],
  PLOMBERIE_SDB: ["Plombier"],
  INSTALL_ARMOIRES: ["Installateur d'armoires / meubles"],
  INSTALL_VANITE: ["Installateur d'armoires / meubles"],
  PEINTURE_MURS: ["Peintre"],
  SABLAGE_PEINTURE_ARMOIRES: ["Peintre"],
  PLANCHER_FLOTTANT: ["Plancher"],
  PORTES_INTERIEURES: ["Menuisier de finition"],
};

/** Recettes jamais confiées en sous-traitance (démolition, temps, extérieur fait par l'équipe). */
const RECETTES_INTERNES = /^(DEMOLITION_|TEMPS_HEURES|ENTREE_PAVE|PATIO_PAVE|REMISE_NIVEAU_PAVE|NETTOYAGE_POLYMERE|MURET_BLOCS|MARCHE_BLOCS|GAZON_PLAQUES|PIERRE_DECORATIVE)/;

/** Spécialités d'une recette : table ci-dessus, sinon déduite de son nom (« Plomberie de … » → Plombier). */
export function specialitesDeRecette(code: string, nom: string): Specialite[] {
  if (SPECIALITES_PAR_RECETTE[code]) return SPECIALITES_PAR_RECETTE[code];
  if (RECETTES_INTERNES.test(code)) return [];
  const sp = normaliserSpecialite(nom);
  return sp !== "Autre" && demandePrixPossible(sp) ? [sp] : [];
}

export interface AssemblageInfo {
  code: string;
  nom: string;
  parametres: Parametre[];
  /** Clés de sous-traitance des lignes de la recette (type SOUS_TRAITANCE). */
  clesSousTraitance: string[];
}

export interface LigneTravail {
  assemblyCode: string;
  mesures: Record<string, number | string | boolean>;
  optionNumero: number;
  /** ECONOMIQUE | STANDARD | HAUT_DE_GAMME (null = option ordinaire). */
  gamme?: string | null;
}

/** Un travail demandé au sous-traitant (ce qui est montré sur la page publique et dans le devis). */
export interface TravailDemande {
  assemblyCode: string;
  libelle: string;
  /** « Surface : 120 pi² », « Coupes : moyen »… */
  details: string[];
  /** Matériaux choisis, en mots (« Céramique : Porcelaine 12 × 24 grise (Standard) »). */
  materiaux: string[];
  /** Options de l'estimation où ce travail apparaît. */
  options: number[];
}

export interface GroupeSpecialite {
  specialite: Specialite;
  travaux: TravailDemande[];
  /** Clés de sous-traitance des recettes du groupe (où poser le coût reçu). */
  cles: string[];
}

const NOM_GAMME: Record<string, string> = { ECONOMIQUE: "Économique", STANDARD: "Standard", HAUT_DE_GAMME: "Haut de gamme" };

const nombre = (n: number) => (Number.isInteger(n) ? String(n) : n.toLocaleString("fr-CA", { maximumFractionDigits: 2 }));

/** Détails lisibles d'une ligne (mesures et choix) et matériaux choisis, sans aucun prix. */
export function decrireLigne(a: AssemblageInfo, mesures: LigneTravail["mesures"], nomMateriau: (code: string) => string | null, gamme?: string | null): { details: string[]; materiaux: string[] } {
  const details: string[] = [];
  const materiaux: string[] = [];
  for (const p of a.parametres) {
    const v = mesures[p.cle] ?? ("defaut" in p ? p.defaut : undefined);
    if (v === undefined || v === null || v === "") continue;
    const libelle = p.libelle ?? p.cle;
    if (p.type === "nombre" && typeof v === "number") details.push(`${libelle} : ${nombre(v)}${p.unite && p.unite !== "forfait" ? ` ${p.unite}` : ""}`);
    else if (p.type === "booleen") { if (v === true) details.push(libelle); }
    else if (p.type === "choix") details.push(`${libelle} : ${String(v)}`);
    else if (p.type === "materiau") {
      const nom = nomMateriau(String(v));
      if (nom) materiaux.push(`${libelle} : ${nom}${gamme && NOM_GAMME[gamme] ? ` (${NOM_GAMME[gamme]})` : ""}`);
    }
  }
  return { details, materiaux };
}

/**
 * Regroupe les lignes de l'estimation par spécialité. Les options de gammes (mêmes travaux, matériaux différents)
 * donnent UN travail avec les matériaux de chaque gamme ; deux lignes identiques ne sont listées qu'une fois.
 */
export function regrouperParSpecialite(lignes: LigneTravail[], assemblages: Record<string, AssemblageInfo>, nomMateriau: (code: string) => string | null): GroupeSpecialite[] {
  const groupes = new Map<Specialite, GroupeSpecialite>();
  for (const l of lignes) {
    const a = assemblages[l.assemblyCode];
    if (!a) continue;
    const { details, materiaux } = decrireLigne(a, l.mesures, nomMateriau, l.gamme);
    for (const sp of specialitesDeRecette(a.code, a.nom)) {
      const g = groupes.get(sp) ?? { specialite: sp, travaux: [], cles: [] };
      for (const c of a.clesSousTraitance) if (!g.cles.includes(c)) g.cles.push(c);
      const meme = g.travaux.find((t) => t.assemblyCode === a.code && t.details.join("|") === details.join("|"));
      if (meme) {
        for (const m of materiaux) if (!meme.materiaux.includes(m)) meme.materiaux.push(m);
        if (!meme.options.includes(l.optionNumero)) meme.options.push(l.optionNumero);
      } else {
        g.travaux.push({ assemblyCode: a.code, libelle: a.nom.replace(/\s*\((sous-traitant[^)]*)\)\s*$/i, ""), details, materiaux, options: [l.optionNumero] });
      }
      groupes.set(sp, g);
    }
  }
  return [...groupes.values()].sort((x, y) => x.specialite.localeCompare(y.specialite, "fr"));
}

/** Devis technique proposé (texte brut, modifiable avant l'envoi). Aucun prix, aucune info du client. */
export function devisTechnique(g: Pick<GroupeSpecialite, "specialite" | "travaux">, o: { piece?: string | null; entreprise: string; notes?: string | null; /** Détail tiré de la 3D (H2), après les travaux. */ detail3d?: string[] | null }): string {
  const lignes: string[] = [];
  lignes.push(`Travaux demandés (${g.specialite.toLowerCase()})${o.piece ? ` — ${o.piece.toLowerCase()}` : ""} :`);
  for (const t of g.travaux) {
    lignes.push(`- ${t.libelle}${t.details.length ? ` : ${t.details.join(" ; ")}` : ""}`);
    for (const m of t.materiaux) lignes.push(`    · ${m}`);
  }
  if (o.detail3d?.length) lignes.push("", ...o.detail3d);
  lignes.push("");
  lignes.push(`Fourni par ${o.entreprise} : les matériaux de finition choisis ci-dessus, sauf indication contraire dans votre prix.`);
  lignes.push(`Fait par ${o.entreprise} : démolition, disposition des débris, coordination du chantier.`);
  lignes.push("Votre prix : main-d'œuvre et fournitures de pose (colle, quincaillerie, petits matériaux), avant taxes. Précisez ce qui est exclu.");
  if (o.notes?.trim()) lignes.push("", `Notes : ${o.notes.trim()}`);
  return lignes.join("\n");
}

/** Chiffres seulement (pour comparer un téléphone écrit de n'importe quelle façon). */
const chiffres = (s: string) => s.replace(/\D/g, "");
const simplifier = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Garde-fou de l'envoi : retourne les infos du client retrouvées dans un texte destiné au sous-traitant (vide = OK).
 * Nom (≥ 4 lettres par mot du nom complet), téléphone (7 derniers chiffres), courriel, adresse (numéro + rue).
 */
export function infosClientTrouvees(texte: string, client: { noms: (string | null | undefined)[]; telephones: (string | null | undefined)[]; courriels: (string | null | undefined)[]; adresses: (string | null | undefined)[] }): string[] {
  const t = simplifier(texte);
  const tChiffres = chiffres(texte);
  const trouve: string[] = [];
  for (const n of client.noms) {
    const s = simplifier(n ?? "");
    if (s.length >= 4 && t.includes(s)) { trouve.push("nom du client"); break; }
    // Nom de famille seul (dernier mot de 4 lettres et plus), en mot entier.
    const mots = s.split(" ").filter((m) => m.length >= 4);
    const famille = mots.length >= 2 ? mots[mots.length - 1] : null;
    if (famille && new RegExp(`(^|[^a-z])${famille.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z]|$)`).test(t)) { trouve.push("nom du client"); break; }
  }
  for (const p of client.telephones) {
    const c = chiffres(p ?? "");
    if (c.length >= 7 && tChiffres.includes(c.slice(-7))) { trouve.push("téléphone du client"); break; }
  }
  for (const c of client.courriels) {
    const s = simplifier(c ?? "");
    if (s.includes("@") && t.includes(s)) { trouve.push("courriel du client"); break; }
  }
  for (const a of client.adresses) {
    const s = simplifier(a ?? "");
    const m = /^(\d+[a-z]?)[ ,-]+(.{4,}?)(,|$)/.exec(s);
    if (m && t.includes(`${m[1]} ${m[2].split(" ").slice(0, 2).join(" ")}`)) { trouve.push("adresse du client"); break; }
    const rue = m?.[2]?.trim();
    if (rue && rue.length >= 6 && t.includes(rue)) { trouve.push("adresse du client"); break; }
  }
  return trouve;
}

/** Référence courte du sujet (« DP-7K3Q ») : 4 caractères sans 0/O/1/I. */
export function nouvelleRef(alea: () => number = Math.random): string {
  const A = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  let s = "";
  for (let i = 0; i < 5; i++) s += A[Math.floor(alea() * A.length) % A.length];
  return `DP-${s}`;
}

/** Retrouve la référence d'une demande dans un sujet de courriel (réponse « RE: … [réf. DP-XXXXX] »). */
export function refDansSujet(sujet: string): string | null {
  const m = /\bDP-([2-9A-HJ-NP-Z]{5})\b/i.exec(sujet ?? "");
  return m ? `DP-${m[1].toUpperCase()}` : null;
}

/** « 1 250,00 $ » / « 1250 » / « 1 250.50$ » → 1250.5 ; illisible ou hors bornes → null. */
export function lireMontant(v: unknown): number | null {
  const s = String(v ?? "").replace(/[\s  ]/g, "").replace(/\$/g, "").replace(/,(\d{1,2})$/, ".$1").replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const n = Number(s);
  return n > 0 && n < 10_000_000 ? Math.round(n * 100) / 100 : null;
}

/** Référence du coût « projet » d'une spécialité dans une option (une seule par spécialité : un nouveau prix remplace l'ancien). */
export const refPrixProjet = (specialite: string) =>
  `projet:${specialite.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;

/**
 * « Utiliser ce prix » : ajustements de l'option après avoir posé le prix reçu. Si l'option a des lignes de
 * sous-traitance pour ces travaux (`clesOption`), le prix va sur la première et les autres passent à 0 (incluses) ;
 * sinon un coût « projet:<spécialité> » est ajouté (le moteur avertit de retirer les tâches de l'équipe).
 * Les anciens coûts de cette spécialité sont remplacés ; les autres ajustements restent.
 */
export function ajustementsAvecPrixProjet(
  tous: AjustementOption[],
  o: { specialite: string; clesOption: string[]; montant: number; sousTraitantNom: string; sousTraitantId: string; motif: string; par: string | null; le: string },
): AjustementOption[] {
  const ref = refPrixProjet(o.specialite);
  const touchees = new Set([ref, ...o.clesOption]);
  const garde = tous.filter((a) => !(a.type === "SOUS_TRAITANCE" && touchees.has(a.ref)));
  const base = { type: "SOUS_TRAITANCE" as const, champ: "cout" as const, par: o.par, le: o.le, sousTraitantId: o.sousTraitantId };
  if (!o.clesOption.length) return [...garde, { ...base, ref, valeur: o.montant, motif: o.motif, nom: `${o.specialite} — ${o.sousTraitantNom}` }];
  const [premiere, ...autres] = o.clesOption;
  return [
    ...garde,
    { ...base, ref: premiere, valeur: o.montant, motif: o.motif },
    ...autres.map((cle) => ({ ...base, ref: cle, valeur: 0, motif: `Inclus dans le prix de ${o.sousTraitantNom} (${premiere})` })),
  ];
}

/**
 * Montant d'un courriel de réponse, seulement s'il n'y en a qu'UN de clair (« 2 400 $ », « 2400$ + tx »). Plusieurs
 * montants (options, taux) → null : L'admin le lit et l'inscrit lui-même. Code PUR.
 */
export function montantDansCourriel(corps: string): number | null {
  const sans = corps.replace(/\b(tps|tvq|taxes?)\b[^\n]*?\d[\d\s.,]*\s*%/gi, "");
  const trouves = [...sans.matchAll(/(\d{1,3}(?:[   ]\d{3})+|\d+)(?:[.,](\d{2}))?\s*\$/g)].map((x) => Number(`${x[1].replace(/[   ]/g, "")}.${x[2] ?? "00"}`));
  const uniques = [...new Set(trouves.filter((n) => n >= 50 && n < 10_000_000))];
  return uniques.length === 1 ? uniques[0] : null;
}
