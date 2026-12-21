/**
 * Changement après signature → avenant (I6, plan suite 2026-12-03) — module PUR.
 *
 * Compare la conception de référence (version signée + choix figés) à la version courante (choix courants) :
 *  - la scène (comparerScenes : murs, ouvertures, zones, finis offerts…) ;
 *  - les choix lisibles (récapitulatif texte : « Comptoir : Quartz blanc → Granit noir ») ;
 *  - le métré (écarts de quantités à commander, par ligne du métré).
 * Puis rédige la description d'un BROUILLON d'avenant : ce qui change et les matériaux à chiffrer. AUCUN prix : L'admin
 * chiffre lui-même l'avenant (montant 0 au brouillon), rien n'est envoyé au client.
 */
import type { Metre, LigneMetre } from "./metre";

export interface EcartMetre {
  cle: string;
  poste: string;
  unite: string;
  /** Fini avant / après (null = aucun fini). */
  finiAvant: string | null;
  finiApres: string | null;
  /** Quantités à commander avant / après. */
  avant: number;
  apres: number;
  ecart: number;
}

export interface ChangementsSignature {
  scene: string[];
  choix: string[];
  metre: EcartMetre[];
  /** Vrai s'il n'y a rien à signaler. */
  aucun: boolean;
}

const fr = (n: number) => n.toLocaleString("fr-CA", { maximumFractionDigits: 1 });
const nomFini = (l: LigneMetre | undefined) => (l?.fini ? l.fini.nom : null);

/** « Libellé : valeur » → [libellé, valeur] (une ligne sans « : » = libellé seul). */
function couper(l: string): [string, string] {
  const i = l.indexOf(" : ");
  return i < 0 ? [l, ""] : [l.slice(0, i), l.slice(i + 3)];
}

/** Différences entre deux récapitulatifs de choix (texteChoix). */
export function comparerRecaps(avant: string[], apres: string[]): string[] {
  const a = new Map(avant.map(couper)), b = new Map(apres.map(couper));
  const out: string[] = [];
  for (const [k, v] of b) {
    if (!a.has(k)) out.push(`${k} : ${v || "ajouté"} (nouveau)`);
    else if (a.get(k) !== v) out.push(`${k} : ${a.get(k) || "—"} → ${v || "—"}`);
  }
  for (const [k, v] of a) if (!b.has(k)) out.push(`${k} : ${v || "—"} (retiré)`);
  return out;
}

/** Écarts de quantités à commander (et changements de fini) entre deux métrés. Lignes inchangées omises. */
export function ecartsMetre(avant: Metre, apres: Metre): EcartMetre[] {
  const ma = new Map(avant.lignes.map((l) => [l.cle, l])), mb = new Map(apres.lignes.map((l) => [l.cle, l]));
  const out: EcartMetre[] = [];
  for (const cle of new Set([...ma.keys(), ...mb.keys()])) {
    const x = ma.get(cle), y = mb.get(cle);
    const qa = x?.quantiteCommande ?? 0, qb = y?.quantiteCommande ?? 0;
    const fa = nomFini(x), fb = nomFini(y);
    if (Math.abs(qb - qa) < 0.05 && fa === fb) continue;
    out.push({ cle, poste: (y ?? x)!.poste, unite: (y ?? x)!.unite, finiAvant: fa, finiApres: fb, avant: qa, apres: qb, ecart: Math.round((qb - qa) * 10) / 10 });
  }
  return out;
}

/** Ligne lisible d'un écart : « Dosseret (Zellige blanc) : 49 → 56 pi² (+ 7 pi²) ». */
export function texteEcart(e: EcartMetre): string {
  const fini = e.finiAvant === e.finiApres ? (e.finiApres ? ` (${e.finiApres})` : "") : ` (${e.finiAvant ?? "aucun"} → ${e.finiApres ?? "aucun"})`;
  const signe = e.ecart > 0 ? "+ " : e.ecart < 0 ? "- " : "";
  return `${e.poste}${fini} : ${fr(e.avant)} → ${fr(e.apres)} ${e.unite}${e.ecart ? ` (${signe}${fr(Math.abs(e.ecart))} ${e.unite})` : ""}`;
}

export function changementsSignature(c: { scene: string[]; recapAvant: string[]; recapApres: string[]; metreAvant: Metre | null; metreApres: Metre | null }): ChangementsSignature {
  const choix = comparerRecaps(c.recapAvant, c.recapApres);
  const metre = c.metreAvant && c.metreApres ? ecartsMetre(c.metreAvant, c.metreApres) : [];
  return { scene: c.scene, choix, metre, aucun: !c.scene.length && !choix.length && !metre.length };
}

/**
 * Description du brouillon d'avenant (texte libre du module d'avenant, max ~2000 caractères). Les modifications de la
 * scène sont techniques (identifiants) : résumées en nombre, la liste complète reste dans l'éditeur et le MCP.
 */
export function descriptionAvenant(c: ChangementsSignature, o: { titre: string; versionSignee: number; versionNouvelle: number }): string {
  const L: string[] = [`Changements à la conception 3D « ${o.titre} » : version signée ${o.versionSignee} → version ${o.versionNouvelle}.`];
  if (c.choix.length) L.push("", "Choix modifiés :", ...c.choix.map((x) => `- ${x}`));
  if (c.scene.length) L.push("", `Plan modifié (${c.scene.length} changement${c.scene.length > 1 ? "s" : ""}) :`, ...c.scene.slice(0, 8).map((x) => `- ${x}`), ...(c.scene.length > 8 ? [`- … et ${c.scene.length - 8} autre(s)`] : []));
  if (c.metre.length) L.push("", "Matériaux (quantités à commander, à chiffrer) :", ...c.metre.map((e) => `- ${texteEcart(e)}`));
  if (c.aucun) L.push("", "Aucune différence de choix ni de quantité détectée.");
  const t = L.join("\n");
  return t.length > 1990 ? `${t.slice(0, 1985)}\n…` : t;
}
