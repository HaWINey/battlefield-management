/**
 * Plan 22 — moteur de proposition de clauses : DÉTERMINISTE, code pur, testé (regles.test.ts).
 *
 * Les étiquettes de l'annexe A sont la règle de base : une clause est incluse si AU MOINS UNE de ses étiquettes est
 * active pour la soumission. Ce fichier est le SEUL endroit où l'on décide qu'une étiquette est active.
 * Ajouter une règle = ajouter un motif ou une condition ici + un test (voir docs/contrat/README.md).
 */
import { ETIQUETTES, type AnalyseContrat, type ClauseModele, type ContexteContrat, type EtatEtiquette, type Etiquette, type Proposition, type TypeTravaux } from "./types";

/** Minuscules sans accents : « Pavé-uni » → « pave-uni ». */
export const normaliser = (s: string): string => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[’']/g, "'");

interface Trouvaille { ligne: string; mot: string }

/** Première ligne qui contient le motif (sur le texte normalisé). */
function chercher(lignes: string[], motif: RegExp): Trouvaille | null {
  for (const l of lignes) {
    const m = motif.exec(normaliser(l));
    if (m) return { ligne: l, mot: m[0].trim() };
  }
  return null;
}

const court = (s: string) => (s.length > 70 ? `${s.slice(0, 67).trimEnd()}…` : s);
const parLigne = (t: Trouvaille, quoi: string) => `la ligne « ${court(t.ligne)} » contient ${quoi}`;

// ── Motifs (texte normalisé : sans accents, en minuscules) ───────────────────────────────────────────────────────────
const M_EXT = /\b(terrassement|excavation|excaver|creusage|amenagement paysager|paysagement|pavage|asphalte|drainage exterieur|nivellement|remblai|tourbe|gazon|plantation|haie|cloture|stationnement|entree de (cour|garage)|pave|muret|drain francais exterieur)\b/;
const M_PAVE = /\b(pave[- ]uni|paves?|muret|maconnerie paysagere|techo[- ]?bloc|permacon|rinox|bolduc|sable polymere)\b/;
/** Mots trop larges pour une cuisine (« comptoir de pierre », « dalle de béton ») : comptés seulement en travaux extérieurs. */
const M_PAVE_EXT = /\b(dalles?|pierres?|bordures?|marches? en (blocs?|pierre)|blocs? de (beton|soutenement))\b/;
const M_BOIS_OUVRAGE = /\b(terrasse|patio|balcon|galerie|deck|pergola)\b/;
const M_BOIS_MATIERE = /\b(bois|cedre|pruche|traite|planches?|composite|trex)\b/;
const M_RENO = /\b(renovation|cuisine|salle de bain|salle d'eau|sous-sol|salon|chambre|ceramique|gypse|armoires?|plancher flottant|plancher de bois|comptoir|vanite|douche|bain|peinture interieure|cloison|plafond)\b/;
const M_DEMO = /\b(demolition|demolir|demantelement|demanteler|arrachage|curetage|retrait (des |de la |du |d')?(armoires?|murs?|cloisons?|revetements?|ceramique|planchers?|plafonds?|gypse|platre|tuiles?))\b/;
const M_SOUS_SOL = /\b(sous-sol|fondations?|drain francais|drains?|impermeabilis\w*|solage)\b/;
const M_ETANCHEITE = /\b(impermeabilis\w*|etancheite|etancheification|etancheifier|membrane (d'etancheite|hydrofuge|d'impermeabilisation|elastomere)|goudronnage)\b/;
const M_NEUF = /\b(construction (residentielle )?neuve|maison neuve|batiment neuf|nouvelle construction|construction d'une maison)\b/;
const M_CUISINE = /\b(cuisine|armoires? de cuisine|comptoir|dosseret)\b/;
const M_SDB = /\b(salle de bain|salle d'eau|douche|vanite|baignoire)\b/;
const M_TERRASSEMENT = /\b(terrassement|excavation|excaver|amenagement paysager|paysagement|nivellement|remblai|tourbe|gazon|plantation|asphalte|pavage|drainage)\b/;

const ASSEMBLAGES_PAVE = /(_PAVE$|^MURET_|^MARCHE_BLOCS$|^NETTOYAGE_POLYMERE$|^PIERRE_DECORATIVE$)/;
const ASSEMBLAGES_DEMO = /^DEMOLITION_/;
const ASSEMBLAGES_TERRASSEMENT = /^(GAZON_|PIERRE_DECORATIVE$)/;

const CATEGORIES_RENO = ["CUISINE", "SALLE_DE_BAIN", "AUTRE_INTERIEUR"];

const oui = (raison: string): EtatEtiquette => ({ active: true, raison });
const non = (raison: string): EtatEtiquette => ({ active: false, raison });

/** Année de construction retenue : correction de l'équipe, sinon référentiel d'adresses. */
export const anneeRetenue = (c: ContexteContrat): number | null => c.corrections?.anneeConstruction ?? c.anneeConstruction ?? null;

/** Étiquettes actives pour une soumission, chacune avec sa raison lisible. */
export function analyserEtiquettes(c: ContexteContrat): { etiquettes: Record<Etiquette, EtatEtiquette>; etancheiteIncluse: boolean; amianteEnEvidence: boolean } {
  const lignes = c.lignes.filter((l) => l && l.trim());
  const exterieurDeType = c.typeSoumission === "EXTERIEUR";
  const interieurDeType = c.typeSoumission === "RENOVATION_INTERIEURE";
  const e = {} as Record<Etiquette, EtatEtiquette>;

  e.BASE = oui("Clause de base du contrat, toujours incluse.");

  // [PAVE] avant [EXT] : du pavé est toujours un travail extérieur.
  const pave = chercher(lignes, M_PAVE) ?? (interieurDeType ? null : chercher(lignes, M_PAVE_EXT));
  const assemblagePave = c.codesAssemblages.find((a) => ASSEMBLAGES_PAVE.test(a));
  e.PAVE = pave ? oui(`Proposée parce que ${parLigne(pave, "du pavé, de la pierre ou de la maçonnerie")}.`)
    : assemblagePave ? oui(`Proposée parce que l'estimation contient l'assemblage ${assemblagePave} (pavé, muret ou pierre).`)
    : non("Retirée : aucun pavé-uni, dalle, muret ni pierre dans la soumission.");

  const boisOuvrage = lignes.map((l) => ({ ligne: l, n: normaliser(l) })).find((l) => M_BOIS_OUVRAGE.test(l.n) && M_BOIS_MATIERE.test(l.n));
  e.BOIS_EXT = boisOuvrage ? oui(`Proposée parce que la ligne « ${court(boisOuvrage.ligne)} » décrit un ouvrage extérieur en bois.`)
    : non("Retirée : aucune terrasse, patio, balcon ni galerie en bois dans la soumission.");

  const ext = chercher(lignes, M_EXT);
  e.EXT = exterieurDeType ? oui("Proposée parce que la soumission est de type « travaux extérieurs ».")
    : ext ? oui(`Proposée parce que ${parLigne(ext, "des travaux extérieurs")}.`)
    : e.PAVE.active ? oui("Proposée parce que la soumission contient du pavé ou de la maçonnerie paysagère (travaux extérieurs).")
    : e.BOIS_EXT.active ? oui("Proposée parce que la soumission contient un ouvrage extérieur en bois.")
    : c.categorie?.code === "TERRASSEMENT" ? oui(`Proposée parce que le lead est classé « ${c.categorie.libelle} ».`)
    : non("Retirée : aucun travail extérieur (terrassement, excavation, pavage) dans la soumission.");

  const reno = chercher(lignes, M_RENO);
  e.RENO = interieurDeType ? oui("Proposée parce que la soumission est de type « rénovation intérieure ».")
    : reno && !exterieurDeType ? oui(`Proposée parce que ${parLigne(reno, "de la rénovation intérieure")}.`)
    : reno && exterieurDeType && /\b(cuisine|salle de bain|sous-sol|ceramique|gypse|armoires?)\b/.test(normaliser(reno.ligne)) ? oui(`Proposée parce que ${parLigne(reno, "de la rénovation intérieure")}.`)
    : c.categorie && CATEGORIES_RENO.includes(c.categorie.code) && !exterieurDeType ? oui(`Proposée parce que le lead est classé « ${c.categorie.libelle} ».`)
    : non("Retirée : aucune rénovation intérieure dans la soumission.");

  const demo = chercher(lignes, M_DEMO);
  const assemblageDemo = c.codesAssemblages.find((a) => ASSEMBLAGES_DEMO.test(a));
  const annee = anneeRetenue(c);
  const ancien = annee == null || annee < 1990;
  const noteAnnee = annee == null ? "année de construction inconnue : clause mise en évidence" : annee < 1990 ? `bâtiment de ${annee}, avant 1990 : clause mise en évidence` : `bâtiment de ${annee}`;
  e.DEMO_RENO = !e.RENO.active ? non("Retirée : aucune rénovation intérieure, donc aucune démolition intérieure.")
    : demo ? oui(`Proposée parce que ${parLigne(demo, "de la démolition intérieure")} (${noteAnnee}).`)
    : assemblageDemo ? oui(`Proposée parce que l'estimation contient l'assemblage ${assemblageDemo} (${noteAnnee}).`)
    : non("Retirée : la rénovation ne prévoit aucune démolition intérieure.");

  const etancheite = chercher(lignes, M_ETANCHEITE);
  const sousSol = chercher(lignes, M_SOUS_SOL);
  e.ETANCH_EXCL = etancheite ? non(`Retirée : l'étanchéité fait partie de la soumission (ligne « ${court(etancheite.ligne)} »). À vérifier : l'exclusion ne protège plus l'entreprise.`)
    : sousSol ? oui(`Proposée parce que ${parLigne(sousSol, "des travaux de sous-sol, de fondation ou de drain")} et que l'étanchéité n'est pas incluse.`)
    : oui("Incluse par défaut : l'étanchéité ne fait pas partie de la soumission.");

  const copro = c.corrections?.copropriete;
  e.COPRO = copro === true ? oui("Proposée parce que l'équipe a indiqué une copropriété ou un immeuble à logements.")
    : copro === false ? non("Retirée : l'équipe a indiqué que ce n'est pas une copropriété.")
    : c.unite?.trim() ? oui(`Proposée parce que l'adresse des travaux a un numéro d'unité (${c.unite.trim()}).`)
    : (c.nbLogements ?? 0) > 1 ? oui(`Proposée parce que l'immeuble compte ${c.nbLogements} logements.`)
    : non("Retirée : l'adresse des travaux n'est ni une copropriété ni un immeuble à logements.");

  const neuf = chercher(lignes, M_NEUF);
  const neufCorrige = c.corrections?.constructionNeuve;
  e.NEUF = neufCorrige === true ? oui("Proposée parce que l'équipe a indiqué une construction résidentielle neuve.")
    : neufCorrige === false ? non("Retirée : l'équipe a indiqué que ce n'est pas une construction neuve.")
    : neuf ? oui(`Proposée parce que ${parLigne(neuf, "une construction neuve")}.`)
    : non("Retirée : ce n'est pas une construction résidentielle neuve.");

  const duree = c.corrections?.dureeJours ?? c.dureeJours;
  e.LONG = duree == null ? non("Retirée : durée du projet inconnue (indiquez-la pour proposer la clause des projets de plus de 5 jours ouvrables).")
    : duree > 5 ? oui(`Proposée parce que le projet dure ${formatJours(duree)} ouvrables, plus de 5.`)
    : non(`Retirée : le projet dure ${formatJours(duree)} ouvrable${duree > 1 ? "s" : ""}, 5 ou moins.`);

  return { etiquettes: e, etancheiteIncluse: !!etancheite, amianteEnEvidence: e.DEMO_RENO.active && ancien };
}

const formatJours = (j: number) => `${String(Math.round(j * 10) / 10).replace(".", ",")} jour${j > 1 ? "s" : ""}`;

/** Types de travaux présents (une ligne de garantie par type), dans un ordre stable. */
export function typesDeTravaux(c: ContexteContrat, e: Record<Etiquette, EtatEtiquette>): TypeTravaux[] {
  const lignes = c.lignes.filter((l) => l && l.trim());
  const types: TypeTravaux[] = [];
  if (e.PAVE.active) types.push("HARDSCAPE");
  const autreExterieur = chercher(lignes.filter((l) => !M_PAVE.test(normaliser(l))), M_TERRASSEMENT) || c.codesAssemblages.some((a) => ASSEMBLAGES_TERRASSEMENT.test(a));
  if (e.EXT.active && (autreExterieur || (!e.PAVE.active && !e.BOIS_EXT.active))) types.push("TERRASSEMENT");
  if (e.BOIS_EXT.active) types.push("BOIS_EXT");
  if (e.NEUF.active) types.push("CONSTRUCTION_NEUVE");
  if (e.RENO.active) {
    const precis: TypeTravaux[] = [];
    if (chercher(lignes, M_CUISINE) || c.categorie?.code === "CUISINE" || c.codesAssemblages.some((a) => /CUISINE|ARMOIRES|COMPTOIR/.test(a))) precis.push("RENO_CUISINE");
    if (chercher(lignes, M_SDB) || c.categorie?.code === "SALLE_DE_BAIN" || c.codesAssemblages.some((a) => /_SDB$|DOUCHE|VANITE/.test(a))) precis.push("RENO_SALLE_DE_BAIN");
    if (chercher(lignes, /\bsous-sol\b/) || c.codesAssemblages.includes("FINITION_SOUS_SOL")) precis.push("RENO_SOUS_SOL");
    types.push(...(precis.length ? precis : (["RENOVATION"] as TypeTravaux[])));
  }
  return types.length ? types : ["AUTRE"];
}

/** Une clause s'applique-t-elle ? (au moins une de ses étiquettes active) */
function etiquetteRetenue(tags: string[], e: Record<Etiquette, EtatEtiquette>): { active: boolean; raison: string } {
  const connues = tags.filter((t): t is Etiquette => (ETIQUETTES as readonly string[]).includes(t));
  const active = connues.find((t) => e[t].active);
  if (active) return { active: true, raison: e[active].raison };
  return { active: false, raison: connues.length ? e[connues[0]].raison : "Retirée : étiquette inconnue du moteur." };
}

/**
 * Propositions pour chaque clause du modèle, puis choix de l'équipe par-dessus (`choix` : { CODE: true|false }).
 * Une clause obligatoire ne se retire jamais.
 */
export function proposerClauses(c: ContexteContrat, clauses: ClauseModele[], choix: Record<string, boolean> = {}): AnalyseContrat {
  const { etiquettes, etancheiteIncluse, amianteEnEvidence } = analyserEtiquettes(c);
  const propositions: Proposition[] = [...clauses].sort((a, b) => a.ordre - b.ordre).map((cl) => {
    if (cl.obligatoire) return { code: cl.code, inclure: true, raison: "Clause obligatoire du contrat.", source: "obligatoire" };
    const r = etiquetteRetenue(cl.tags, etiquettes);
    const manuel = choix[cl.code];
    if (typeof manuel === "boolean" && manuel !== r.active) {
      return { code: cl.code, inclure: manuel, raison: `${manuel ? "Ajoutée" : "Retirée"} par l'équipe. Règle : ${r.raison}`, source: "manuel" };
    }
    return { code: cl.code, inclure: r.active, raison: r.raison, source: "regle" };
  });
  const retenues = new Set(propositions.filter((p) => p.inclure).map((p) => p.code));
  return {
    etiquettes,
    typesTravaux: typesDeTravaux(c, etiquettes),
    amianteEnEvidence: amianteEnEvidence && retenues.has("IMPREVUS_AMIANTE"),
    etancheiteIncluse,
    propositions,
  };
}
