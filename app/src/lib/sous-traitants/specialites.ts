/**
 * Liste FIXE des spécialités de sous-traitants (2026-11-07). Avant, la spécialité était
 * du texte libre : « designer intérieur », « Designer Intérieur », « Designer »… donnaient
 * autant d'options en double dans les filtres. Le formulaire n'offre plus que cette liste,
 * et `normaliserSpecialite` ramène n'importe quel libellé (ancien, IA, import) à l'une d'elles.
 */

export const SPECIALITES = [
  "Designer intérieur",
  "Peintre",
  "Gypse / tirage de joints",
  "Plâtrier",
  "Céramique / carrelage",
  "Plancher",
  "Ébéniste / fabricant d'armoires",
  "Fournisseur d'armoires",
  "Comptoirs",
  "Fournisseur de céramique / plancher",
  "Plombier",
  "Électricien",
  "Portes et fenêtres",
  "Menuisier de finition",
  "Homme à tout faire",
  "Installateur d'armoires / meubles",
  "Vitres de douche / verre",
  "Ventilation / chauffage",
  "Excavation / terrassement",
  "Autre",
] as const;

export type Specialite = (typeof SPECIALITES)[number];

function cle(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Mots-clés → spécialité, dans l'ordre (le premier qui correspond gagne). */
const REGLES: [RegExp, Specialite][] = [
  [/design/, "Designer intérieur"],
  [/tout faire|handyman|homme a tout|bricol|petits travaux/, "Homme à tout faire"],
  [/douche|vitr|miroir/, "Vitres de douche / verre"],
  [/install.*(armoire|meuble|vanite|lavabo)|(armoire|meuble).*install|assemblage/, "Installateur d'armoires / meubles"],
  [/fournisseur.*(armoire|cuisine)|(armoire|cuisine).*fournisseur|quincaillerie/, "Fournisseur d'armoires"],
  [/fournisseur.*(ceramique|plancher|carrelage|tuile)|couvre plancher/, "Fournisseur de céramique / plancher"],
  [/comptoir|quartz|granit/, "Comptoirs"],
  [/armoire|eben|cuisiniste/, "Ébéniste / fabricant d'armoires"],
  [/peint/, "Peintre"],
  [/platr/, "Plâtrier"],
  [/gyps|joint|systeme interieur|finition interieure/, "Gypse / tirage de joints"],
  [/ceramique|carrel|tuile|marbre/, "Céramique / carrelage"],
  [/plancher|bois franc|sablage/, "Plancher"],
  [/plomb/, "Plombier"],
  [/electri/, "Électricien"],
  [/porte|fenetre/, "Portes et fenêtres"],
  [/menuis|charpent|moulure|escalier/, "Menuisier de finition"],
  [/ventil|chauff|thermopompe|climatis/, "Ventilation / chauffage"],
  [/excav|terrass|paysag|pavage/, "Excavation / terrassement"],
];

export function estSpecialite(s: string): s is Specialite {
  return (SPECIALITES as readonly string[]).includes(s);
}

/** Ramène un libellé quelconque à une spécialité de la liste (« Autre » si rien ne correspond). */
export function normaliserSpecialite(brut: string | null | undefined): Specialite {
  const s = (brut ?? "").trim();
  if (estSpecialite(s)) return s;
  const k = cle(s);
  for (const [re, sp] of REGLES) if (re.test(k)) return sp;
  return "Autre";
}

/** Libellé lisible du statut de référencement d'un designer (copie dans Sous-traitants). */
export function statutReferencement(r: {
  statut: string;
  emailOptOut: boolean;
  derniereReponseAt: Date | null;
  ententes: { statut: string }[];
}): { label: string; ton: "ok" | "attente" | "refus" | "neutre" } {
  if (r.ententes.some((e) => e.statut === "SIGNEE")) return { label: "Entente signée", ton: "ok" };
  if (r.emailOptOut) return { label: "Refusé (désabonné)", ton: "refus" };
  if (r.statut === "INACTIF") return { label: "Refusé / arrêté", ton: "refus" };
  if (r.ententes.some((e) => e.statut === "ANNULEE")) return { label: "Entente annulée", ton: "refus" };
  if (r.ententes.some((e) => e.statut === "ENVOYEE")) return { label: "Entente envoyée", ton: "attente" };
  if (r.statut === "ACTIF") return { label: "Partenaire actif", ton: "ok" };
  if (r.statut === "INTERESSE") return { label: "Intéressé", ton: "attente" };
  if (r.statut === "CONTACTE") return { label: r.derniereReponseAt ? "Contacté, a répondu" : "Contacté", ton: "attente" };
  return { label: "Pas encore contacté", ton: "neutre" };
}

/** Codes RBQ → spécialité, du plus spécialisé au plus général (une entreprise détient souvent plusieurs codes). */
const RBQ_PRIORITE: [string, Specialite][] = [
  ["15.5", "Plombier"],
  ["16", "Électricien"],
  ["4.2", "Céramique / carrelage"],
  ["12", "Ébéniste / fabricant d'armoires"],
  ["9", "Gypse / tirage de joints"],
  ["15", "Ventilation / chauffage"],
  ["8", "Portes et fenêtres"],
  ["2.5", "Excavation / terrassement"],
  ["2.7", "Excavation / terrassement"],
];

/** Spécialité déduite des sous-catégories RBQ (match « 15 » ⇒ 15.x, jamais 150) ; repli sur le libellé. */
export function specialiteDepuisRbq(codes: string[], nom = "", repli?: string | null): Specialite {
  for (const [code, sp] of RBQ_PRIORITE) {
    if (codes.some((c) => c === code || c.startsWith(`${code}.`))) {
      if (sp === "Gypse / tirage de joints" && /pl[aâ]tr/i.test(nom)) return "Plâtrier";
      return sp;
    }
  }
  return normaliserSpecialite(repli ?? nom);
}
