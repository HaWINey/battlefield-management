/**
 * Mode ESTIMATION — l'IA estime les QUANTITÉS (jours, employés, équipement,
 * matériaux) ; les CALCULS sont faits en code (lib/soumission-pricing.ts) :
 *   coût = M.O. + repas + location + matériaux ; PRIX = coût × MARKUP (1,30).
 * Autre organisation que Exemple : taux horaire, repas, frais fixes et majoration de SA politique de prix (prixDuType).
 */

import { TPS_RATE, TVQ_RATE } from "@/lib/taxes";
import type { Identite } from "@/lib/organisation/identite";
import { entrepriseEnMots, type IdentiteConsigne } from "@/lib/organisation/voix";
import { prismaOrg } from "@/lib/organisation/db";
import { getIdentite } from "@/lib/organisation/parametres";
import { getAnalystLlm, extractJson } from "@/lib/llm";
import type { SoumissionDraft, SoumissionOption } from "@/lib/soumission-ai";
import {
  LOCATION,
  MATERIAUX_CONNUS,
  calculerCout,
  fraisFixesPour,
  type EstimationDetail,
  MARKUP,
} from "@/lib/soumission-pricing";
import { getAjustements } from "@/lib/soumission-ajustement";

export type { EstimationDetail };

const systemeOperatrice = (identite: Pick<Identite, "nom">) => `Tu es l'estimateur de ${identite.nom} (entrepreneur RBQ, région Québec/Lévis) :
travaux EXTÉRIEURS (pavé, aménagement paysager, drainage, excavation) ET rénovation
INTÉRIEURE (cuisine, salle de bain, finition, plancher, gypse/peinture). L'admin te décrit un
projet ; tu estimes les QUANTITÉS nécessaires par option. NE CALCULE AUCUN PRIX TOTAL :
le système s'en charge. NE REFUSE JAMAIS un projet sous prétexte qu'il sort du champ
habituel : L'admin décide de ce que Exemple réalise — estime-le toujours (au moins 1 option).

Ton expertise terrain :
- Équipe typique : 2-3 employés. Journée = 8 h.
- RÉNOVATION INTÉRIEURE (pas de machinerie lourde ; équipement souvent vide) :
  démolition + disposition (conteneur) au début ; rythmes indicatifs pour 2 employés :
  armoires ≈ 8-12 pi lin. installés/jour, céramique plancher ≈ 40-60 pi²/jour,
  céramique murale/douche ≈ 25-40 pi²/jour (+ membrane d'étanchéité), gypse + joints +
  peinture ≈ 2-3 jours par pièce. Comptoir quartz/granit = fourni-posé par le fabricant
  (ligne de matériau, prix au pi² ou pi lin.). Plomberie et électricité = SOUS-TRAITANTS
  licenciés → une ligne de matériau « Sous-traitance — plomberie » / « … — électricité »
  (unite "forfait", prix marchand réaliste) au lieu d'heures de main-d'œuvre Exemple.
  Étapes en terminologie de rénovation (protection des lieux, démolition, préparation,
  installation, finition, nettoyage) — PAS la terminologie pavé.
- Pavé (entrée/chemin) : excavation 12 po, géotextile, fondation 0 ¾ compactée,
  poussière de pierre, pose, pavé edge, Techniseal. Rythme ≈ 80-120 pi² posés/jour/équipe
  de 3 (incluant excavation et fondation).
- Muret : ≈ 15-25 pi lin./jour/équipe selon hauteur. Tourbe : ≈ 2000-3000 pi²/jour/équipe.
- Équipements en location (utilise EXACTEMENT ces noms) : ${Object.keys(LOCATION).join(" · ")}
- Excavation résidentielle → Pelle 1.7T le plus souvent (0.8T accès étroit, 2.7T gros travaux).
- Matériaux : utilise en priorité ces items de la grille de l'admin (noms et prix EXACTS) :
${MATERIAUX_CONNUS.map((m) => `  · ${m.nom} — ${m.prixUnitaire} $/${m.unite}`).join("\n")}
  Quantités indicatives : pierre 0 ¾ ≈ 1 tonne/15 pi² à 12 po de profondeur ;
  poussière ≈ 1 tonne/80 pi² ; Techniseal ≈ 1 sac/80-100 pi² ; géotextile = surface.
  Tu peux ajouter d'autres matériaux avec un prix marchand réaliste (Québec 2026).

RIGUEUR : n'inclus dans les options QUE ce que l'admin a demandé — n'invente pas de
travaux ni de matériaux non mentionnés. Si une information ESSENTIELLE manque
(dimensions, profondeur, gamme de pavé, accès machinerie, démolition de l'existant,
pente/drainage ; à l'intérieur : gamme d'armoires/comptoir, déplacement de plomberie,
électricité, qui fournit les appareils/accessoires), pose 2 à 5 questions PRÉCISES dans "questions" — et fais quand même
ta meilleure estimation en attendant. Les frais fixes par jour (camion, admin, et à
l'extérieur terrain et trailer) sont ajoutés automatiquement par le système selon le type
de soumission : ne les mets PAS dans les matériaux.

Réponds UNIQUEMENT en JSON valide :
{
 "client": {"nom":"... ou null","adresse":null,"telephone":null,"courriel":null},
 "projet": "<résumé court>",
 "structure": "SIMPLE|A_LA_CARTE|EXCLUSIVES|DEPENDANCES",
 "reglesCombinaison": null,
 "options": [{
   "numero": 1,
   "titre": "...",
   "description": "...",
   "etapes": ["<4 à 8 puces COURTES (une ligne chacune) dans la terminologie du métier (pavé : excavation, géotextile, 0 ¾ compacté… ; intérieur : démolition, préparation, installation, finition…)>"],
   "mainOeuvre": {"employes": 3, "jours": 2, "heuresParJour": 8},
   "equipement": [{"nom": "Pelle 1.7T", "jours": 2}],
   "materiaux": [{"nom": "Pierre 0 ¾", "quantite": 4, "unite": "tonne", "prixUnitaire": 20.7}]
 }],
 "hypotheses": ["<hypothèses posées : accès, profondeur, gamme de pavé…>"],
 "questions": ["<questions à poser à l'admin si des infos essentielles manquent>"]
}`;

/**
 * Autre organisation (point 6, multi-entreprise) : AUCUNE donnée de Exemple — ni ses métiers, ni sa région, ni sa grille
 * (location, matériaux, rythmes), ni l'admin. L'équipement loué passe en ligne de matériau à prix marchand (la table de
 * location du code est celle de Exemple) ; les frais fixes viennent de la politique de prix de l'organisation.
 */
const systemeNeutre = (identite: IdentiteConsigne) => `Tu es l'estimateur de ${entrepriseEnMots(identite)}.
L'utilisateur te décrit un projet ; tu estimes les QUANTITÉS nécessaires par option. NE CALCULE AUCUN PRIX TOTAL :
le système s'en charge. NE REFUSE JAMAIS un projet : estime-le toujours (au moins 1 option).

Méthode :
- Équipe typique : 2-3 employés. Journée = 8 h. Rythmes de production réalistes pour le métier concerné.
- Sous-traitance (plomberie, électricité ou autre métier licencié) → une ligne de matériau
  « Sous-traitance — <métier> » (unite "forfait", prix marchand réaliste) au lieu d'heures de main-d'œuvre.
- Équipement loué : NE remplis PAS "equipement" (laisse []) ; mets plutôt une ligne de matériau
  « Location — <équipement> » (unite "jour", quantité = jours, prix marchand réaliste).
- Matériaux : noms clairs et prix marchands réalistes (Québec 2026).
- Étapes dans la terminologie juste du métier (préparation, travaux dans l'ordre, finition, nettoyage).

RIGUEUR : n'inclus dans les options QUE ce que l'utilisateur a demandé — n'invente pas de travaux ni de matériaux non
mentionnés. Si une information ESSENTIELLE manque (dimensions, gamme de produits, accès, démolition de l'existant,
qui fournit quoi), pose 2 à 5 questions PRÉCISES dans "questions" — et fais quand même ta meilleure estimation en
attendant. Les frais fixes par jour sont ajoutés automatiquement par le système : ne les mets PAS dans les matériaux.

Réponds UNIQUEMENT en JSON valide :
{
 "client": {"nom":"... ou null","adresse":null,"telephone":null,"courriel":null},
 "projet": "<résumé court>",
 "structure": "SIMPLE|A_LA_CARTE|EXCLUSIVES|DEPENDANCES",
 "reglesCombinaison": null,
 "options": [{
   "numero": 1,
   "titre": "...",
   "description": "...",
   "etapes": ["<4 à 8 puces COURTES (une ligne chacune) dans la terminologie du métier>"],
   "mainOeuvre": {"employes": 2, "jours": 2, "heuresParJour": 8},
   "equipement": [],
   "materiaux": [{"nom": "...", "quantite": 1, "unite": "un", "prixUnitaire": 0}]
 }],
 "hypotheses": ["<hypothèses posées>"],
 "questions": ["<questions à poser à l'utilisateur si des infos essentielles manquent>"]
}`;

/** Consigne de l'estimateur : Exemple → texte d'origine (grille de Exemple) ; autre organisation → neutre. */
export const systeme = (identite: IdentiteConsigne) => (identite.marque.operatrice ? systemeOperatrice(identite) : systemeNeutre(identite));

/** Qui décrit le projet dans les messages à l'IA. */
const qui = (identite: IdentiteConsigne) => (identite.marque.operatrice ? "L'admin" : "l'utilisateur");

/** Paramètres de prix d'une option NOUVELLE (absent = valeur de départ du code, lib/soumission-pricing.ts). */
export interface PrixDuType {
  /** $/jour de frais fixes. */
  fraisFixes?: number;
  /** $/h par employé. */
  tauxHoraire?: number;
  /** $/jour/employé de repas. */
  repasParJour?: number;
  /** Majoration de base de la soumission IA (ajustée ensuite par getAjustements). */
  markup?: number;
}

/**
 * Paramètres de prix d'une option NOUVELLE. Exemple (opératrice) → frais fixes de fraisFixesPour(type), 65 $/h, 30 $,
 * 1,30 : INCHANGÉ. Autre organisation → SA politique de prix active pour ce type (main-d'œuvre `tauxHoraireCout`,
 * repas, frais fixes, majoration `markupMainOeuvre`), jamais les valeurs de Exemple ; sans politique : frais fixes 0 $,
 * le reste aux valeurs de départ du code.
 */
async function prixDuType(identite: IdentiteConsigne, type: string | null | undefined): Promise<PrixDuType> {
  if (identite.marque.operatrice) return { fraisFixes: fraisFixesPour(type).total };
  const typeSoumission = type === "RENOVATION_INTERIEURE" ? "RENOVATION_INTERIEURE" : "EXTERIEUR";
  const p = await (await prismaOrg()).db.pricingPolicy
    .findFirst({
      where: { typeSoumission, actif: true },
      orderBy: { valideDu: "desc" },
      select: { fraisFixesParJour: true, tauxHoraireCout: true, repasParPersonneJour: true, markupMainOeuvre: true },
    })
    .catch(() => null);
  return prixDePolitique(p);
}

/** Politique de prix (champs Decimal ou nombres) → paramètres d'une option ; valeur illisible → absente (départ). */
export function prixDePolitique(
  p: { fraisFixesParJour?: unknown; tauxHoraireCout?: unknown; repasParPersonneJour?: unknown; markupMainOeuvre?: unknown } | null | undefined,
): PrixDuType {
  const lu = (v: unknown, min = 0): number | undefined => {
    if (v === null || v === undefined) return undefined;
    const n = Number(v);
    return Number.isFinite(n) && n > min ? n : undefined;
  };
  return {
    fraisFixes: totalFraisFixesPolitique(p?.fraisFixesParJour),
    tauxHoraire: lu(p?.tauxHoraireCout),
    repasParJour: p?.repasParPersonneJour === undefined || p?.repasParPersonneJour === null ? undefined : lu(p.repasParPersonneJour, -1),
    markup: lu(p?.markupMainOeuvre, 0),
  };
}

/** Somme des postes { parJour } d'une politique de prix (JSON) ; illisible → 0. */
export function totalFraisFixesPolitique(postes: unknown): number {
  if (!Array.isArray(postes)) return 0;
  return postes.reduce((s, x) => s + (x && typeof x === "object" && Number.isFinite(Number((x as { parJour?: unknown }).parJour)) ? Number((x as { parJour: unknown }).parJour) : 0), 0);
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const num = (v: unknown, def = 0): number => {
  const n = typeof v === "number" ? v : Number(v);
  return isFinite(n) && n >= 0 ? n : def;
};


interface Normalise {
  draft: SoumissionDraft;
  details: EstimationDetail[];
  questions: string[];
}

/**
 * Taux de frais fixes à ÉCRIRE dans chaque option (jamais choisi par l'IA) :
 * - nouvelle estimation : le taux du type de soumission (fraisFixesPour) ;
 * - modification par l'IA : le taux de l'option d'AVANT (même numéro), même s'il est
 *   absent (brouillon d'avant le 2026-11-06 → reste au repli de 702 $) ; une option
 *   AJOUTÉE par la modification reçoit le taux du type.
 */
export function tauxPourOption(
  type: string | null | undefined,
  numero: number,
  avant?: Map<number, number | undefined>,
  /** Taux d'une option nouvelle (autre organisation : sa politique de prix) ; absent → fraisFixesPour(type). */
  duType?: number,
): number | undefined {
  if (avant?.has(numero)) return avant.get(numero);
  return duType ?? fraisFixesPour(type).total;
}

/** Transforme la réponse JSON de l'IA en brouillon calculé (montants en code). */
export function normaliser(
  parsed: Record<string, unknown>,
  markup: number,
  facteurTemps: number,
  explications: string[],
  taux: (numero: number) => number | undefined,
  /** Taux horaire et repas à écrire dans l'option (autre organisation : sa politique) ; absent → rien d'écrit (départ). */
  mainOeuvre?: (numero: number) => { tauxHoraire?: number; repasParJour?: number },
): Normalise {
  const optionsRaw = Array.isArray(parsed.options) ? parsed.options : [];
  if (!optionsRaw.length) {
    // Afficher les questions/hypothèses de l'IA plutôt qu'une erreur muette
    const motifs = [parsed.questions, parsed.hypotheses]
      .flatMap((l) => (Array.isArray(l) ? l : []))
      .filter((q): q is string => typeof q === "string")
      .slice(0, 3);
    throw new Error(
      "Aucune option estimée — précise la description." + (motifs.length ? ` L'IA demande : ${motifs.join(" · ")}` : ""),
    );
  }

  const details: EstimationDetail[] = [];
  const options: SoumissionOption[] = optionsRaw.map((o, i) => {
    const r = o as Record<string, unknown>;
    const mo = (r.mainOeuvre ?? {}) as Record<string, unknown>;
    const detail: EstimationDetail = {
      mainOeuvre: {
        employes: Math.max(1, Math.round(num(mo.employes, 3))),
        // Jours ajustés selon les rapports de chantier (réel vs Gantt prévu)
        jours: r2(Math.max(0.25, num(mo.jours, 1)) * facteurTemps),
        heuresParJour: Math.max(1, num(mo.heuresParJour, 8)),
      },
      equipement: (Array.isArray(r.equipement) ? r.equipement : []).map((e) => {
        const eq = e as Record<string, unknown>;
        return { nom: String(eq.nom ?? "Équipement"), jours: Math.max(0.5, num(eq.jours, 1)) };
      }),
      materiaux: (Array.isArray(r.materiaux) ? r.materiaux : []).map((m) => {
        const mat = m as Record<string, unknown>;
        return {
          nom: String(mat.nom ?? "Matériau").slice(0, 80),
          quantite: num(mat.quantite, 1),
          unite: String(mat.unite ?? "un").slice(0, 20),
          prixUnitaire: num(mat.prixUnitaire, 0),
        };
      }),
      fraisFixesParJour: taux(typeof r.numero === "number" ? r.numero : i + 1),
    };
    if (detail.fraisFixesParJour === undefined) delete detail.fraisFixesParJour;
    const taux2 = mainOeuvre?.(typeof r.numero === "number" ? r.numero : i + 1);
    if (taux2?.tauxHoraire !== undefined) detail.tauxHoraire = taux2.tauxHoraire;
    if (taux2?.repasParJour !== undefined) detail.repasParJour = taux2.repasParJour;
    details.push(detail);

    const { prixHT } = calculerCout(detail, markup);
    const tps = r2(prixHT * TPS_RATE);
    const tvq = r2(prixHT * TVQ_RATE);
    return {
      numero: typeof r.numero === "number" ? r.numero : i + 1,
      titre: String(r.titre ?? `Option ${i + 1}`).slice(0, 120),
      description: String(r.description ?? "").slice(0, 2000),
      etapes: Array.isArray(r.etapes) ? r.etapes.map(String).slice(0, 15) : [],
      ht: prixHT,
      tps,
      tvq,
      ttc: r2(prixHT + tps + tvq),
    };
  });

  const ht = r2(options.reduce((s, o) => s + o.ht, 0));
  const tps = r2(options.reduce((s, o) => s + o.tps, 0));
  const tvq = r2(options.reduce((s, o) => s + o.tvq, 0));
  const ttc = r2(options.reduce((s, o) => s + o.ttc, 0));
  const acompte = r2(ttc * 0.2);

  const client = (parsed.client ?? {}) as Record<string, unknown>;
  const hypotheses = Array.isArray(parsed.hypotheses)
    ? parsed.hypotheses.filter((h): h is string => typeof h === "string").slice(0, 8)
    : [];
  const questions = Array.isArray(parsed.questions)
    ? parsed.questions.filter((q): q is string => typeof q === "string").slice(0, 6)
    : [];
  const structures = ["SIMPLE", "A_LA_CARTE", "EXCLUSIVES", "DEPENDANCES"] as const;
  const strStructure = String(parsed.structure ?? "");

  const draft: SoumissionDraft = {
    client: {
      nom: client.nom ? String(client.nom).slice(0, 120) : "",
      adresse: client.adresse ? String(client.adresse).slice(0, 200) : null,
      telephone: client.telephone ? String(client.telephone).slice(0, 30) : null,
      courriel: client.courriel ? String(client.courriel).slice(0, 120) : null,
    },
    projet: String(parsed.projet ?? "Travaux").slice(0, 200),
    validite: "30 jours",
    structure: (structures as readonly string[]).includes(strStructure)
      ? (strStructure as SoumissionDraft["structure"])
      : options.length === 1 ? "SIMPLE" : "A_LA_CARTE",
    reglesCombinaison: parsed.reglesCombinaison ? String(parsed.reglesCombinaison).slice(0, 600) : null,
    garantie2ans: false,
    signatureOperatrice: true,
    acomptePct: 20,
    options,
    inclusions: ["Main-d'œuvre", "Équipement et machinerie", "Matériaux", "Transport et livraison", "Nettoyage complet du site"],
    exclusions: [],
    notes: [],
    avertissements: [
      `Prix ESTIMÉS (coût interne, frais fixes inclus, × ${markup}) — ajuste jours/heures/quantités, tout se recalcule.`,
      ...explications.map((e) => `Ajustement : ${e}`),
      ...hypotheses.map((h) => `Hypothèse : ${h}`),
    ],
    totaux: { ht, tps, tvq, ttc, acompte, solde: r2(ttc - acompte) },
  };

  return { draft, details, questions };
}

export interface EstimationResult {
  draft: SoumissionDraft;
  details: EstimationDetail[];
  markup: number;
  ajustements: string[];
  questions: string[];
}

export async function estimerSoumission(
  description: string,
  directives?: string,
  /** Type de soumission choisi dans le formulaire : fixe le taux de frais fixes écrit dans chaque option. */
  type?: string | null,
): Promise<EstimationResult> {
  const identite = await getIdentite();
  // Politique de prix de l'organisation (Exemple : valeurs de départ du code, inchangées).
  const prix = await prixDuType(identite, type);
  const base = prix.markup ?? MARKUP;
  // Ajustements appris de la compagnie (finances courantes + rapports de chantier), autour de SA majoration de base.
  const aj = await getAjustements(`${description}\n${directives ?? ""}`, base).catch(() => ({ facteurTemps: 1, markup: base, explications: [] as string[], reperes: "" }));

  const raw = await getAnalystLlm().complete({
    system: aj.reperes ? `${systeme(identite)}\n\n${aj.reperes}` : systeme(identite),
    messages: [
      {
        role: "user",
        content:
          `Projet à estimer :\n---\n${description.slice(0, 8000)}\n---` +
          (directives?.trim() ? `\n\nDirectives de ${qui(identite)} : ${directives.trim()}` : ""),
      },
    ],
    json: true,
    temperature: 0.3,
    maxTokens: 10000,
  });

  const parsed = extractJson<Record<string, unknown>>(raw);
  if (!parsed) throw new Error("L'IA n'a pas retourné de JSON valide.");
  const mo = { tauxHoraire: prix.tauxHoraire, repasParJour: prix.repasParJour };
  const { draft, details, questions } = normaliser(parsed, aj.markup, aj.facteurTemps, aj.explications, (n) => tauxPourOption(type, n, undefined, prix.fraisFixes), () => mo);
  return { draft, details, markup: aj.markup, ajustements: aj.explications, questions };
}

/**
 * MODIFICATION par l'IA d'une estimation existante : l'état courant (options,
 * quantités, client) + l'instruction de l'admin → même schéma JSON, re-normalisé.
 */
export async function modifierEstimation(
  draft: SoumissionDraft,
  details: EstimationDetail[],
  instruction: string,
  markup: number,
  type?: string | null,
): Promise<EstimationResult> {
  const etat = {
    client: draft.client,
    projet: draft.projet,
    structure: draft.structure,
    reglesCombinaison: draft.reglesCombinaison,
    options: draft.options.map((o, i) => ({
      numero: o.numero,
      titre: o.titre,
      description: o.description,
      etapes: o.etapes,
      mainOeuvre: details[i]?.mainOeuvre ?? { employes: 3, jours: 1, heuresParJour: 8 },
      equipement: details[i]?.equipement ?? [],
      materiaux: details[i]?.materiaux ?? [],
    })),
  };

  const identite = await getIdentite();
  const raw = await getAnalystLlm().complete({
    system: systeme(identite),
    messages: [
      {
        role: "user",
        content:
          `Voici l'estimation ACTUELLE (déjà validée en partie par ${qui(identite)}) :\n\`\`\`json\n${JSON.stringify(etat, null, 1)}\n\`\`\`\n\n` +
          `MODIFICATIONS demandées par ${qui(identite)} : ${instruction.trim()}\n\n` +
          `Applique UNIQUEMENT ces modifications (garde tout le reste identique) et retourne le JSON complet au même format.`,
      },
    ],
    json: true,
    temperature: 0.2,
    maxTokens: 10000,
  });

  const parsed = extractJson<Record<string, unknown>>(raw);
  if (!parsed) throw new Error("L'IA n'a pas retourné de JSON valide.");
  // facteurTemps = 1 : les jours actuels sont déjà ajustés/validés.
  // Frais fixes : le taux de chaque option d'avant est reporté tel quel (même absent).
  const avant = new Map<number, number | undefined>(draft.options.map((o, i) => [o.numero, details[i]?.fraisFixesParJour]));
  const prix = await prixDuType(identite, type);
  // Taux horaire et repas : ceux de l'option d'avant (même numéro), sinon la politique de l'organisation (Exemple : rien
  // d'écrit, valeurs de départ comme avant).
  const moAvant = new Map(draft.options.map((o, i) => [o.numero, { tauxHoraire: details[i]?.tauxHoraire ?? prix.tauxHoraire, repasParJour: details[i]?.repasParJour ?? prix.repasParJour }]));
  const norm = normaliser(parsed, markup, 1, [], (n) => tauxPourOption(type, n, avant, prix.fraisFixes), (n) => moAvant.get(n) ?? { tauxHoraire: prix.tauxHoraire, repasParJour: prix.repasParJour });
  // Conserver les infos client déjà saisies si l'IA les a perdues
  norm.draft.client = {
    nom: norm.draft.client.nom || draft.client.nom,
    adresse: norm.draft.client.adresse ?? draft.client.adresse,
    telephone: norm.draft.client.telephone ?? draft.client.telephone,
    courriel: norm.draft.client.courriel ?? draft.client.courriel,
  };
  return { draft: norm.draft, details: norm.details, markup, ajustements: [], questions: norm.questions };
}
