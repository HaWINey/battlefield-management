/**
 * Pont MCP — module Contrat (plan 22) : contrat d'entreprise + garantie par soumission, app/(app)/devis/contrat-actions.ts.
 * Voir modules/leads.ts pour le modèle.
 *  - on appelle l'action EXPORTÉE (rôles, audit, rafraîchissement = ceux de l'onglet « Contrat ») ;
 *  - contrat.modifierGaranties REMPLACE toutes les lignes : on relit le contrat et on fusionne (mode fusion par
 *    `typeTravaux`, et `garderLesAutres` pour ne toucher qu'une ligne) ;
 *  - valider le contrat engage l'entreprise (clauses + garantie offertes au client) : approbation de l'admin ;
 *  - lectures (aperçu, contrat signé, garanties en vigueur) par lib/contrat (prismaOrg : entreprise du jeton seulement).
 * Le contrat n'existe que pour l'organisation opératrice (lib/contrat/service.ts, contratDisponible) : ailleurs, les
 * lectures répondent « non disponible ».
 */
import { contratChoisirClause, contratCorriger, contratEnvoyerCertificat, contratModifierGaranties, contratSuggestionsIa, contratValider } from "@/app/(app)/devis/contrat-actions";
import { chargerContrat, type LigneSaisie } from "@/lib/contrat/service";
import { garantiesActives, lireContratSigne } from "@/lib/contrat/lecture";
import { texteDesBlocs } from "@/lib/contrat/assembler";
import { titreClause } from "@/lib/contrat/ia";
import { LIBELLE_STATUT } from "@/lib/contrat/empreinte";
import type { CorrectionsContrat, LigneGarantie } from "@/lib/contrat/types";
import { S, booleen, exigerRole, nombre, str, strOu, type ActionMcp } from "../types";
import { prismaOrg } from "@/lib/organisation/db";

const ROLES = ["ADMIN", "OFFICE"] as const;
const NON_DISPONIBLE = { ok: false, error: "Contrat non disponible pour cette soumission." } as const;
const QUOTE = S.id("Soumission (quoteId)");
const SOUMISSION_INTROUVABLE = { ok: false, error: "Soumission introuvable." } as const;

/** Soumission lue dans l'entreprise du jeton seulement (prismaOrg) : null si elle n'y est pas. */
async function soumissionDeLEntreprise(quoteId: string): Promise<{ id: string; numero: string } | null> {
  if (!quoteId) return null;
  const { db } = await prismaOrg();
  return db.quote.findFirst({ where: { id: quoteId }, select: { id: true, numero: true } });
}

const LIGNE = {
  type: "object",
  properties: {
    typeTravaux: { type: "string", description: "Type de travaux de la ligne (HARDSCAPE, TERRASSEMENT, BOIS_EXT, RENO_CUISINE, RENO_SALLE_DE_BAIN, RENO_SOUS_SOL, RENOVATION, CONSTRUCTION_NEUVE, AUTRE ; ligne fusionnée : codes joints par « + », ex. HARDSCAPE+TERRASSEMENT). Absent = ligne libre." },
    libelle: { type: "string", description: "Travaux couverts, tels que le client les lit" },
    dureeMois: { type: "number", description: "Durée en mois (0 = aucune garantie ; 12 = 1 an)" },
    couverture: { type: "string", description: "Ce qui est couvert (requis si dureeMois > 0)" },
    exclusions: { type: "string", description: "Exclusions propres à la ligne, une par ligne" },
    visitesMax: { type: "number", description: "Visites de service au plus (0 à 20, défaut 2)" },
    confirmee: { type: "boolean", description: "true = durée confirmée par l'équipe (exigé avant contrat_valider). Absent = à confirmer." },
  },
};

type Existante = LigneGarantie & { id?: string };

/**
 * Lignes à envoyer à l'action : chaque ligne fournie dont le `typeTravaux` existe déjà reprend les champs absents de la
 * ligne existante (fusion). `garderLesAutres` : les lignes existantes non mentionnées restent, à leur place.
 */
export function fusionnerLignes(existantes: Existante[], fournies: Record<string, unknown>[], garderLesAutres: boolean): LigneSaisie[] {
  const parType = new Map(existantes.map((l) => [l.typeTravaux, l]));
  const saisie = (l: Record<string, unknown>): LigneSaisie => {
    const type = strOu(l.typeTravaux);
    const base = type ? parType.get(type) : undefined;
    const pris = <T>(cle: keyof LigneGarantie, conv: (v: unknown) => T | undefined): T | undefined => (l[cle] === undefined || l[cle] === null ? (base?.[cle] as T | undefined) : conv(l[cle]));
    return {
      typeTravaux: type,
      libelle: pris("libelle", str) ?? "",
      dureeMois: pris("dureeMois", nombre) ?? NaN,
      couverture: pris("couverture", (v) => (typeof v === "string" ? v : str(v))),
      exclusions: pris("exclusions", (v) => (typeof v === "string" ? v : str(v))),
      visitesMax: pris("visitesMax", nombre),
      // Une ligne retouchée redevient « à confirmer » sauf confirmation explicite (règle de modifierGaranties).
      confirmee: l.confirmee === undefined ? false : booleen(l.confirmee),
    };
  };
  if (!garderLesAutres) return fournies.map(saisie);
  const parTypeFourni = new Map(fournies.filter((l) => strOu(l.typeTravaux)).map((l) => [str(l.typeTravaux), l]));
  const gardees: LigneSaisie[] = existantes.map((e) => {
    const f = parTypeFourni.get(e.typeTravaux);
    if (f) return saisie(f);
    return { typeTravaux: e.typeTravaux, libelle: e.libelle, dureeMois: e.dureeMois, couverture: e.couverture, exclusions: e.exclusions, visitesMax: e.visitesMax, confirmee: e.confirmee };
  });
  const nouvelles = fournies.filter((l) => !strOu(l.typeTravaux) || !parType.has(str(l.typeTravaux))).map(saisie);
  return [...gardees, ...nouvelles];
}

export const ACTIONS_CONTRAT: ActionMcp[] = [
  // ── Lectures ────────────────────────────────────────────────────────────────
  {
    nom: "contrat.apercu",
    module: "contrat",
    categorie: "lecture",
    outil: "contrat_apercu",
    description:
      "Contrat d'entreprise + garantie d'une soumission (onglet « Contrat ») : statut (à valider / validé / à revalider), version du modèle, clauses PROPOSÉES avec leur raison et leur source (obligatoire, règle, choix manuel), clauses retenues, lignes de garantie (durée par type de travaux, confirmée ou non), types de travaux détectés, données manquantes (bloquantes pour la validation), avertissements, suggestions IA enregistrées et le TEXTE du contrat rempli. Ensuite : contrat_garantie_modifier, contrat.choisirClause, contrat.corriger, puis contrat_valider.",
    schema: { type: "object", properties: { quoteId: QUOTE }, required: ["quoteId"] },
    appeler: async (a) => {
      await exigerRole(...ROLES);
      // La soumission d'abord, dans l'entreprise du jeton : un id d'une autre compagnie (ou inexistant) est « introuvable »,
      // avant toute lecture ou écriture du contrat (audit 2e organisation, ISO-MCP-ID).
      if (!(await soumissionDeLEntreprise(str(a.quoteId)))) return SOUMISSION_INTROUVABLE;
      const e = await chargerContrat(str(a.quoteId), { ecrire: true });
      if (!e) return NON_DISPONIBLE;
      return {
        quoteId: e.quoteId,
        numero: e.numero,
        signee: e.signee,
        statut: e.statut,
        statutLibelle: LIBELLE_STATUT[e.statut],
        valideLe: e.valideLe?.toISOString() ?? null,
        valideParNom: e.valideParNom,
        modeleVersion: e.modele.version,
        typesTravaux: e.analyse.typesTravaux,
        clausesProposees: e.clauses.map((c) => ({
          code: c.code,
          titre: titreClause(c),
          section: c.section,
          obligatoire: c.obligatoire,
          inclure: c.proposition.inclure,
          raison: c.proposition.raison,
          source: c.proposition.source,
        })),
        clausesRetenues: e.clausesRetenues,
        garanties: e.garanties.map((g) => ({ typeTravaux: g.typeTravaux, libelle: g.libelle, dureeMois: g.dureeMois, couverture: g.couverture, exclusions: g.exclusions, visitesMax: g.visitesMax, confirmee: g.confirmee })),
        pdfGarantieAJour: e.pdfGarantieAJour,
        corrections: e.corrections,
        manquants: e.manquants,
        avertissements: e.avertissements,
        options: e.options,
        suggestionsIa: e.suggestionsIa ?? null,
        texte: texteDesBlocs(e.blocs),
      };
    },
  },
  {
    nom: "contrat.signeLire",
    module: "contrat",
    categorie: "lecture",
    outil: "contrat_signe_lire",
    description: "Contrat SIGNÉ d'un projet ou d'une soumission (projectId ou quoteId, au moins un) : signataire et date, version du modèle, clauses retenues, données figées, garanties avec leur état et leurs dates (début = fin des travaux, expiration), documents (PDF signé, certificat de garantie). Liste vide = aucun contrat signé.",
    schema: { type: "object", properties: { projectId: S.id("Projet"), quoteId: QUOTE } },
    appeler: async (a) => {
      await exigerRole(...ROLES);
      const quoteId = strOu(a.quoteId) ?? null;
      const projectId = strOu(a.projectId) ?? null;
      if (!quoteId && !projectId) return { ok: false, error: "Indique projectId ou quoteId." };
      return { contrats: (await lireContratSigne({ quoteId, projectId })) ?? [] };
    },
  },
  {
    nom: "contrat.garantiesActives",
    module: "contrat",
    categorie: "lecture",
    outil: "garanties_actives",
    description: "Garanties des contrats signés, par client ou par projet, avec dates de début (fin des travaux) et d'expiration, couverture et visites : pour un appel de service (« est-ce encore garanti ? »). Par défaut : garanties en vigueur ou en attente de la fin des travaux ; toutes: true inclut les expirées. recherche = nom du client, du projet ou numéro SOU.",
    schema: {
      type: "object",
      properties: {
        clientId: S.id("Client"),
        projectId: S.id("Projet"),
        recherche: S.texte("Nom du client, du projet ou numéro de soumission"),
        toutes: S.bool("true = inclure les garanties expirées"),
      },
    },
    appeler: async (a) => {
      await exigerRole(...ROLES);
      return {
        contrats: await garantiesActives({
          clientId: strOu(a.clientId) ?? null,
          projectId: strOu(a.projectId) ?? null,
          recherche: strOu(a.recherche) ?? null,
          seulementEnVigueur: !booleen(a.toutes),
        }),
      };
    },
  },
  // ── Écritures (soumission non signée) ─────────────────────────────────────────
  {
    nom: "contrat.modifierGaranties",
    module: "contrat",
    categorie: "interne",
    outil: "contrat_garantie_modifier",
    description:
      "Modifie les lignes de garantie d'une soumission NON signée (une ligne par type de travaux). `lignes` REMPLACE la liste (ajout, retrait, fusion de types « A+B »). Fusion : une ligne fournie avec le même typeTravaux qu'une ligne existante reprend les champs absents de celle-ci (ex. { typeTravaux: \"HARDSCAPE\", dureeMois: 60, confirmee: true } ne change que la durée). garderLesAutres: true = les lignes existantes non mentionnées restent (modifier UNE ligne sans tout ressaisir). Une ligne modifiée redevient « à confirmer » sauf confirmee: true. Toutes les lignes doivent être confirmées avant contrat_valider ; la garantie du contrat est la source de vérité (le PDF de soumission est refait à la validation au besoin).",
    schema: {
      type: "object",
      properties: {
        quoteId: QUOTE,
        lignes: { type: "array", items: LIGNE, description: "Lignes de garantie (voir la fusion par typeTravaux ci-dessus)" },
        garderLesAutres: S.bool("true = garder les lignes existantes non mentionnées (défaut : la liste fournie remplace tout)"),
      },
      required: ["quoteId", "lignes"],
    },
    appeler: async (a) => {
      await exigerRole(...ROLES);
      const quoteId = str(a.quoteId);
      const fournies = (Array.isArray(a.lignes) ? a.lignes : []).filter((l): l is Record<string, unknown> => !!l && typeof l === "object");
      if (!fournies.length) return { ok: false, error: "Fournis au moins une ligne de garantie (durée 0 = aucune garantie)." };
      const e = await chargerContrat(quoteId, { ecrire: true });
      if (!e) return NON_DISPONIBLE;
      return contratModifierGaranties(quoteId, fusionnerLignes(e.garanties, fournies, booleen(a.garderLesAutres)));
    },
  },
  {
    nom: "contrat.choisirClause",
    module: "contrat",
    categorie: "interne",
    description: "Active (inclure: true) ou retire (inclure: false) une clause FACULTATIVE du contrat d'une soumission non signée ; inclure: null = revenir à la proposition des règles. Codes : contrat_apercu (clausesProposees).",
    schema: {
      type: "object",
      properties: {
        quoteId: QUOTE,
        code: S.texte("Code de la clause"),
        inclure: { type: ["boolean", "null"], description: "true = inclure, false = retirer, null = revenir à la règle" },
      },
      required: ["quoteId", "code"],
    },
    appeler: (a) => contratChoisirClause(str(a.quoteId), str(a.code), a.inclure === undefined || a.inclure === null || a.inclure === "" ? null : booleen(a.inclure)),
  },
  {
    nom: "contrat.corriger",
    module: "contrat",
    categorie: "interne",
    description: "Précisions qui changent les clauses proposées : année de construction du bâtiment (amiante avant 1990), copropriété, construction neuve, durée prévue en jours ouvrables. Seuls les champs fournis changent ; null efface la précision.",
    schema: {
      type: "object",
      properties: {
        quoteId: QUOTE,
        anneeConstruction: { type: ["number", "null"], description: "Année de construction" },
        copropriete: { type: ["boolean", "null"], description: "Bâtiment en copropriété" },
        constructionNeuve: { type: ["boolean", "null"], description: "Construction neuve" },
        dureeJours: { type: ["number", "null"], description: "Durée prévue des travaux en jours ouvrables" },
      },
      required: ["quoteId"],
    },
    appeler: (a) => {
      const c: CorrectionsContrat = {};
      if (a.anneeConstruction !== undefined) c.anneeConstruction = a.anneeConstruction === null ? null : nombre(a.anneeConstruction) ?? null;
      if (a.copropriete !== undefined) c.copropriete = a.copropriete === null ? null : booleen(a.copropriete);
      if (a.constructionNeuve !== undefined) c.constructionNeuve = a.constructionNeuve === null ? null : booleen(a.constructionNeuve);
      if (a.dureeJours !== undefined) c.dureeJours = a.dureeJours === null ? null : nombre(a.dureeJours) ?? null;
      return contratCorriger(str(a.quoteId), c);
    },
  },
  {
    nom: "contrat.suggestionsIa",
    module: "contrat",
    categorie: "interne",
    description: "Demande à l'IA des suggestions de clauses pour le contrat d'une soumission (drapeau « contrat_ia ») : enregistrées sur la fiche, JAMAIS appliquées d'office. Les lire ensuite avec contrat_apercu (suggestionsIa), puis appliquer au besoin par contrat.choisirClause.",
    schema: { type: "object", properties: { quoteId: QUOTE }, required: ["quoteId"] },
    appeler: (a) => contratSuggestionsIa(str(a.quoteId)),
  },
  {
    nom: "contrat.valider",
    module: "contrat",
    categorie: "interne",
    outil: "contrat_valider",
    // Engage l'entreprise envers le client (clauses et garantie offertes) : L'admin approuve lui-même.
    approbation: true,
    description:
      "Valide le contrat et la garantie pour la version COURANTE de la soumission (exigé avant send_quote). Refusé s'il manque une donnée ou si une ligne de garantie n'est pas confirmée. Si la garantie imprimée dans le PDF de soumission diffère des lignes, le PDF est refait (même numéro, même lien). Une soumission modifiée après validation redevient « à revalider ». Passe par l'approbation de l'admin.",
    schema: { type: "object", properties: { quoteId: QUOTE }, required: ["quoteId"] },
    // Audit 2e organisation (F7) : la soumission doit être de l'entreprise du jeton AVANT de créer une demande.
    apercuApprobation: async (a) => {
      const q = await soumissionDeLEntreprise(str(a.quoteId));
      return q ? { ok: true, quoteId: q.id, numero: q.numero } : SOUMISSION_INTROUVABLE;
    },
    appeler: (a) => contratValider(str(a.quoteId)),
  },
  {
    nom: "contrat.envoyerCertificat",
    module: "contrat",
    categorie: "sortant",
    description:
      "Envoie au client, par courriel transactionnel sans montant, son certificat de garantie DATÉ (généré quand le projet passe à « terminé »). Passe par l'approbation de l'admin ; une demande est créée d'office à la fin de chaque projet qui a un contrat signé.",
    schema: { type: "object", properties: { quoteId: QUOTE }, required: ["quoteId"] },
    appeler: (a) => contratEnvoyerCertificat(str(a.quoteId)),
  },
];
