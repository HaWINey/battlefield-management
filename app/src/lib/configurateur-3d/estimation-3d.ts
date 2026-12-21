/**
 * Choix du client → estimation (G2 du plan « la suite ») — partie PURE (testée) : lignes prévues à partir du métré,
 * écarts avec les lignes déjà dans l'estimation, refus d'une estimation qui n'est plus un brouillon.
 *
 * Branchement sur l'estimateur (sans réécrire sa logique) : chaque fini lié à un matériau du catalogue (FiniCatalogue
 * .materialId, ou .productListingId relié à un matériau par MaterialProductLink) devient une ligne de la recette
 * « FOURNITURE_3D » (un matériau, une quantité à commander : pertes du métré comprises) dans l'option « Matériaux du
 * configurateur 3D » ; le moteur d'estimation la chiffre comme toute autre ligne. Fini sans matériau lié : ligne
 * « à préciser » (matériau vide → point bloquant du moteur) et fini listé « à relier ». Les lignes restent « à
 * confirmer » (mesures proposées) : L'admin relit, rien n'est envoyé.
 */

import type { Parametre } from "@/lib/estimate/types";
import type { ConfigScene, RoleFini } from "./scene/schema";
import { FAMILLE_DU_ROLE } from "./materials/catalogue";
import type { LigneMetre, Metre } from "./metre";

export const CODE_RECETTE_3D = "FOURNITURE_3D";
export const TITRE_OPTION_3D = "Matériaux du configurateur 3D";

/** Postes de la recette (paramètre « poste »). */
export const POSTES_3D = [
  "Dosseret", "Plancher", "Peinture des murs", "Peinture, mur d'accent", "Comptoirs", "Comptoir de l'îlot",
  "Armoires du haut", "Armoires du bas", "Armoires de l'îlot", "Poignées", "Moulures",
] as const;

/** Recette créée dans l'organisation au premier usage (même forme que les recettes du catalogue de départ). */
export const RECETTE_3D: { code: string; nom: string; typeSoumission: "RENOVATION_INTERIEURE"; uniteMesure: string; parametres: Parametre[]; lignes: { type: "MATERIAU"; ref: string; quantiteFormule: string; ordre: number }[]; etapesClient: string[]; description: string } = {
  code: CODE_RECETTE_3D,
  nom: "Fourniture de matériaux (configurateur 3D)",
  typeSoumission: "RENOVATION_INTERIEURE",
  uniteMesure: "selon le matériau",
  parametres: [
    { cle: "poste", type: "choix", libelle: "Poste", options: [...POSTES_3D] },
    { cle: "materiau", type: "materiau", libelle: "Matériau" },
    { cle: "quantite", type: "nombre", libelle: "Quantité à commander (pertes comprises)", requis: true },
  ],
  lignes: [{ type: "MATERIAU", ref: "$materiau", quantiteFormule: "quantite", ordre: 1 }],
  etapesClient: ["Fourniture des matériaux choisis"],
  description: "{poste} : quantité tirée du configurateur 3D, pertes comprises.",
};

/** Matériau du catalogue relié à un fini (code = clé du moteur d'estimation). */
export interface MateriauLie { code: string; nom: string; unite: string }

export interface LignePrevue {
  cle3d: string;
  poste: (typeof POSTES_3D)[number];
  /** Fini choisi, lisible (« Zellige blanc cassé, 3x12, pose verticale »). */
  fini: string | null;
  materiau: MateriauLie | null;
  quantite: number;
  unite: string;
  aPreciser: boolean;
  avertissement?: string;
}

/** Ligne de la recette déjà dans l'estimation. */
export interface LigneExistante { id: string; mesures: Record<string, unknown> }

const POSTE_DE_CLE: Record<string, (typeof POSTES_3D)[number]> = {
  dosseret: "Dosseret", plancher: "Plancher", comptoir: "Comptoirs", "comptoir-ilot": "Comptoir de l'îlot",
  "armoires:haut": "Armoires du haut", "armoires:bas": "Armoires du bas", "armoires:ilot": "Armoires de l'îlot", poignees: "Poignées", moulures: "Moulures",
};
function posteDe(l: LigneMetre): (typeof POSTES_3D)[number] {
  if (l.cle.startsWith("peinture:")) return l.cle.startsWith("peinture:mursAccent:") ? "Peinture, mur d'accent" : "Peinture des murs";
  return POSTE_DE_CLE[l.cle] ?? "Moulures";
}

/** Unité ramenée à une forme commune (« pi2 », « pi carré » → « pi² »…). */
export function normaliserUnite(u: string): string {
  const s = u.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  if (/^(pi ?(2|²|ca|car)|pi carres?|pieds? carres?|pc|sq ?ft)\.?$/.test(s)) return "pi²";
  if (/^(pi ?lin\.?|pied lineaire|pieds lineaires|pl|pi\.? ?l\.?)$/.test(s)) return "pi lin.";
  if (/^(un\.?|u\.?|unites?|ea|ch\.?|chacun|piece|pieces|caissons?)$/.test(s)) return "un.";
  if (/^(gal\.?|gallons?|gl)$/.test(s)) return "gallon";
  return s;
}

/** Couverture de la peinture (pi² par gallon et par couche) et nombre de couches : mêmes valeurs que les recettes. */
export const COUVERTURE_PEINTURE = 350;
export const COUCHES_PEINTURE = 2;

/** Quantité dans l'unité du matériau ; conversion connue (peinture pi² → gallons) ou avertissement. */
export function convertir(l: LigneMetre, m: MateriauLie): { quantite: number; avertissement?: string } {
  const de = l.unite, vers = normaliserUnite(m.unite);
  if (vers === de) return { quantite: l.quantiteCommande };
  if (de === "pi²" && vers === "gallon" && l.clePerte === "peinture") {
    return { quantite: Math.ceil((l.quantiteCommande * COUCHES_PEINTURE) / COUVERTURE_PEINTURE), avertissement: `converti : ${l.quantiteCommande} pi² × ${COUCHES_PEINTURE} couches ÷ ${COUVERTURE_PEINTURE} pi²/gallon` };
  }
  return { quantite: l.quantiteCommande, avertissement: `unité du matériau « ${m.unite} » différente du métré (${l.unite}) : quantité à convertir à la main` };
}

const cleLien = (famille: string, cle: string) => `${famille}/${cle}`;

/**
 * Lignes prévues : une par ligne du métré reprise dans l'estimation. `liens` : matériau relié à chaque fini
 * (« famille/clé » → matériau, absent ou null = aucun).
 */
export function lignesPrevues(metre: Metre, scene: Pick<ConfigScene, "finis">, liens: Map<string, MateriauLie | null>): { lignes: LignePrevue[]; aRelier: string[] } {
  const lignes: LignePrevue[] = [];
  const aRelier = new Set<string>();
  for (const l of metre.lignes) {
    if (!l.pourEstimation || l.quantiteCommande <= 0) continue;
    const role = l.role as RoleFini | null;
    const famille = role ? scene.finis[role]?.catalogue ?? FAMILLE_DU_ROLE[role] : null;
    const m = famille && l.fini ? liens.get(cleLien(famille, l.fini.cle)) ?? null : null;
    const fini = l.fini ? [l.fini.nom, ...l.fini.details].join(", ") : null;
    if (!m) {
      aRelier.add(l.fini && famille ? `${l.poste} : ${l.fini.nom} (fini « ${famille}/${l.fini.cle} » sans matériau du catalogue)` : `${l.poste} : aucun fini choisi dans la scène`);
      lignes.push({ cle3d: l.cle, poste: posteDe(l), fini, materiau: null, quantite: l.quantiteCommande, unite: l.unite, aPreciser: true });
      continue;
    }
    const c = convertir(l, m);
    lignes.push({ cle3d: l.cle, poste: posteDe(l), fini, materiau: m, quantite: c.quantite, unite: m.unite, aPreciser: false, ...(c.avertissement ? { avertissement: c.avertissement } : {}) });
  }
  return { lignes, aRelier: [...aRelier] };
}

/** Mesures d'une ligne de la recette (poste, matériau, quantité + repères du configurateur). */
export function mesuresDe(p: LignePrevue): Record<string, string | number> {
  return { poste: p.poste, materiau: p.materiau?.code ?? "", quantite: p.quantite, cle3d: p.cle3d, fini: p.fini?.slice(0, 200) ?? "" };
}

export interface Ecart {
  genre: "ajout" | "modif" | "retrait" | "inchange";
  cle3d: string;
  texte: string;
  ligneId?: string;
  mesures?: Record<string, string | number>;
}

const nb = (n: number) => n.toLocaleString("fr-CA", { maximumFractionDigits: 2 });

/** Écarts entre les lignes prévues et celles de l'estimation (lignes de la recette du configurateur seulement). */
export function ecartsEstimation(prevues: LignePrevue[], existantes: LigneExistante[]): Ecart[] {
  const out: Ecart[] = [];
  const restantes = [...existantes];
  const prendre = (p: LignePrevue) => {
    let i = restantes.findIndex((e) => e.mesures.cle3d === p.cle3d);
    if (i < 0) i = restantes.findIndex((e) => !e.mesures.cle3d && e.mesures.poste === p.poste && String(e.mesures.materiau ?? "") === (p.materiau?.code ?? ""));
    return i < 0 ? null : restantes.splice(i, 1)[0];
  };
  for (const p of prevues) {
    const quoi = `${p.poste}${p.fini ? ` (${p.fini})` : ""}`;
    const mat = p.materiau ? `${p.materiau.nom} [${p.materiau.code}]` : "à préciser";
    const e = prendre(p);
    const mesures = mesuresDe(p);
    if (!e) { out.push({ genre: "ajout", cle3d: p.cle3d, texte: `Ajout : ${quoi} — ${nb(p.quantite)} ${p.unite}, ${mat}`, mesures }); continue; }
    const q0 = Number(e.mesures.quantite ?? 0), m0 = String(e.mesures.materiau ?? "");
    const diffs: string[] = [];
    if (m0 !== (p.materiau?.code ?? "")) diffs.push(`matériau ${m0 || "à préciser"} → ${p.materiau?.code ?? "à préciser"}`);
    if (Math.abs(q0 - p.quantite) > 1e-6) diffs.push(`${nb(q0)} → ${nb(p.quantite)} ${p.unite}`);
    const autres = e.mesures.poste !== p.poste || e.mesures.cle3d !== p.cle3d || String(e.mesures.fini ?? "") !== mesures.fini;
    if (diffs.length || autres) out.push({ genre: "modif", cle3d: p.cle3d, ligneId: e.id, texte: `Changement : ${quoi} — ${diffs.length ? diffs.join(", ") : "description mise à jour"}`, mesures });
    else out.push({ genre: "inchange", cle3d: p.cle3d, ligneId: e.id, texte: `Inchangé : ${quoi} — ${nb(p.quantite)} ${p.unite}` });
  }
  for (const e of restantes) out.push({ genre: "retrait", cle3d: String(e.mesures.cle3d ?? ""), ligneId: e.id, texte: `Retrait : ${String(e.mesures.poste ?? "ligne")}${e.mesures.fini ? ` (${String(e.mesures.fini)})` : ""} — n'est plus dans le métré` });
  return out;
}

/** Opérations de modifier_estimation pour appliquer les écarts dans l'option du configurateur. */
export function operationsDe(ecarts: Ecart[], optionId: string): Record<string, unknown>[] {
  return ecarts.flatMap((e): Record<string, unknown>[] => {
    if (e.genre === "ajout") return [{ op: "ajouter_ligne", option_id: optionId, recette: CODE_RECETTE_3D, mesures: e.mesures }];
    if (e.genre === "modif") return [{ op: "modifier_ligne", ligne_id: e.ligneId, mesures: e.mesures }];
    if (e.genre === "retrait") return [{ op: "supprimer_ligne", ligne_id: e.ligneId }];
    return [];
  });
}

/** Refus : on ne met à jour qu'un brouillon (jamais une soumission envoyée, acceptée ou signée). null = permis. */
export function refusMiseAJour(e: { statut: string; statutSoumission?: string | null }): string | null {
  if (e.statut === "VERROUILLE") return "Estimation verrouillée (soumission envoyée ou signée) : rien n'est changé. Créer une nouvelle version de l'estimation, ou une nouvelle estimation (nouvelle: true).";
  if (e.statutSoumission && e.statutSoumission !== "BROUILLON") return `Soumission ${e.statutSoumission.toLowerCase()} : seule une estimation dont la soumission est un brouillon se met à jour. Rien n'est changé (nouvelle: true pour une nouvelle estimation).`;
  return null;
}
