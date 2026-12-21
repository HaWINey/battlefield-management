/**
 * Pont MCP — module Campagnes courriel (app/(app)/campagnes/actions.ts). Voir modules/leads.ts pour le modèle.
 *  - créer / modifier un brouillon = interne (rien ne part) ; lancer, test, relance suggérée = sortant ;
 *  - updateCampagne remplace TOUT le contenu : on relit le brouillon et on fusionne ;
 *  - genererCourrielIa / analyserCampagne appellent l'IA (payante) mais n'envoient rien.
 */
import {
  analyserCampagne,
  annulerPlanification,
  appliquerRelanceSuggeree,
  createCampagne,
  deleteCampagne,
  envoyerTestCampagne,
  exclureDestinataire,
  genererCourrielIa,
  lancerCampagne,
  previewAudience,
  updateCampagne,
  type AudienceCriteres,
} from "@/app/(app)/campagnes/actions";
import { prismaOrg } from "@/lib/organisation/db";
import { S, booleen, exigerRole, nombre, str, strOu, type ActionMcp } from "../types";

const CHAMPS_CONTENU = {
  nom: S.texte("Nom interne de la campagne"),
  objectif: S.texte("Objectif (ex. remplir le carnet de mai)"),
  sujet: S.texte("Sujet du courriel ({prenom} et {nom} sont remplacés)"),
  corps: S.texte("Corps du courriel ({prenom} et {nom} sont remplacés). Texte simple, ou HTML si estHtml. JAMAIS de prix ; signé « Exemple »."),
  estHtml: S.bool("Le corps (et la relance) sont du HTML brandé"),
  relanceJours: S.nombre("Relance automatique aux non-répondants après N jours (1 à 60 ; vide = aucune relance)"),
  relanceSujet: S.texte("Sujet de la relance"),
  relanceCorps: S.texte("Corps de la relance"),
};

const CHAMPS_AUDIENCE = {
  anciensClients: S.bool("Clients avec au moins un projet terminé"),
  tousClients: S.bool("Tous les clients avec courriel"),
  sousTraitants: S.bool("Sous-traitants actifs"),
  specialite: S.texte("Filtre facultatif sur la spécialité des sous-traitants"),
  referenceurs: S.bool("Partenaires de référencement (courtiers, designers…)"),
  typeReferenceur: S.texte("Filtre facultatif sur le type de partenaire"),
  selection: {
    type: "array",
    description: "Contacts choisis un par un (s'ajoutent aux cases) : { type: rbq|partenaire|soustraitant, id }",
    items: { type: "object", properties: { type: { type: "string", enum: ["rbq", "partenaire", "soustraitant"] }, id: { type: "string" } }, required: ["type", "id"] },
  },
};

function criteres(a: Record<string, unknown>): AudienceCriteres {
  const selection = Array.isArray(a.selection)
    ? (a.selection as Record<string, unknown>[])
        .map((x) => ({ type: str(x?.type) as "rbq" | "partenaire" | "soustraitant", id: str(x?.id) }))
        .filter((x) => x.id && ["rbq", "partenaire", "soustraitant"].includes(x.type))
    : undefined;
  return {
    anciensClients: booleen(a.anciensClients),
    tousClients: booleen(a.tousClients),
    sousTraitants: booleen(a.sousTraitants),
    specialite: strOu(a.specialite),
    referenceurs: booleen(a.referenceurs),
    typeReferenceur: strOu(a.typeReferenceur),
    selection: selection?.length ? selection : undefined,
  };
}

function contenu(v: Record<string, unknown>) {
  const rj = nombre(v.relanceJours);
  return {
    nom: str(v.nom),
    objectif: strOu(v.objectif),
    sujet: str(v.sujet),
    corps: typeof v.corps === "string" ? v.corps : "",
    estHtml: booleen(v.estHtml),
    relanceJours: rj ? Math.round(rj) : undefined,
    relanceSujet: strOu(v.relanceSujet),
    relanceCorps: typeof v.relanceCorps === "string" && v.relanceCorps.trim() ? v.relanceCorps : undefined,
  };
}

export const ACTIONS_CAMPAGNES: ActionMcp[] = [
  // ── Lectures ────────────────────────────────────────────────────────────────
  {
    nom: "campagnes.listerCampagnes",
    module: "campagnes",
    outil: "campagnes_courriel",
    categorie: "lecture",
    description: "Liste les campagnes courriel (plus récentes d'abord) avec statut, objectif, dates et compteurs (destinataires, envoyés, échecs, exclus, ouvertures, clics, relances).",
    schema: { type: "object", properties: { statut: S.choix(["BROUILLON", "PLANIFIEE", "EN_COURS", "RELANCE_PLANIFIEE", "TERMINEE"], "Filtre facultatif"), max: S.nombre("Nombre max (défaut 20, max 50)") } },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const { db } = await prismaOrg();
      const statut = strOu(a.statut);
      const rows = await db.campagne.findMany({
        where: statut ? { statut: statut as never } : {},
        orderBy: { createdAt: "desc" },
        take: Math.min(Math.max(Math.round(nombre(a.max) ?? 20), 1), 50),
        select: {
          id: true, nom: true, objectif: true, sujet: true, statut: true, estHtml: true, relanceJours: true,
          envoiPlanifieAt: true, lanceeAt: true, createdAt: true, analyseIaAt: true,
          destinataires: { select: { statut: true, ouvertAt: true, clicAt: true, relanceEnvoyeAt: true } },
        },
      });
      return rows.map(({ destinataires: d, ...c }) => ({
        ...c,
        destinataires: d.length,
        envoyes: d.filter((x) => x.statut === "ENVOYE").length,
        echecs: d.filter((x) => x.statut === "ECHEC").length,
        exclus: d.filter((x) => x.statut === "EXCLU").length,
        enAttente: d.filter((x) => x.statut === "EN_ATTENTE").length,
        ouverts: d.filter((x) => x.ouvertAt).length,
        clics: d.filter((x) => x.clicAt).length,
        relancesEnvoyees: d.filter((x) => x.relanceEnvoyeAt).length,
      }));
    },
  },
  {
    nom: "campagnes.detailCampagne",
    module: "campagnes",
    outil: "campagne_courriel_detail",
    categorie: "lecture",
    description: "Détail d'une campagne courriel : contenu (sujet, corps, relance), statut, statistiques, dernière analyse IA archivée et destinataires (filtrables par statut, 50 max).",
    schema: {
      type: "object",
      properties: { id: S.id("Campagne"), statutDestinataire: S.choix(["EN_ATTENTE", "ENVOYE", "ECHEC", "EXCLU"], "Filtre facultatif des destinataires") },
      required: ["id"],
    },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const { db } = await prismaOrg();
      const c = await db.campagne.findUnique({
        where: { id: str(a.id) },
        include: { createdBy: { select: { name: true } }, destinataires: { select: { statut: true, ouvertAt: true, clicAt: true, relanceEnvoyeAt: true } } },
      });
      if (!c) return { ok: false, error: "Campagne introuvable." };
      const filtre = strOu(a.statutDestinataire);
      const destinataires = await db.campagneDestinataire.findMany({
        where: { campagneId: c.id, ...(filtre ? { statut: filtre as never } : {}) },
        orderBy: { nom: "asc" },
        take: 50,
        select: { id: true, nom: true, email: true, statut: true, envoyeAt: true, relanceEnvoyeAt: true, ouvertAt: true, clicAt: true, nbOuvertures: true, nbClics: true, erreur: true, clientId: true, sousTraitantId: true, referrerId: true },
      });
      let analyse: unknown = null;
      try {
        analyse = c.analyseIa ? JSON.parse(c.analyseIa) : null;
      } catch {
        analyse = null;
      }
      const d = c.destinataires;
      return {
        id: c.id, nom: c.nom, objectif: c.objectif, statut: c.statut, sujet: c.sujet, corps: c.corps.slice(0, 6000), estHtml: c.estHtml,
        relanceJours: c.relanceJours, relanceSujet: c.relanceSujet, relanceCorps: c.relanceCorps?.slice(0, 4000) ?? null,
        envoiPlanifieAt: c.envoiPlanifieAt, lanceeAt: c.lanceeAt, createdAt: c.createdAt, creePar: c.createdBy?.name ?? null,
        stats: {
          total: d.length,
          envoyes: d.filter((x) => x.statut === "ENVOYE").length,
          echecs: d.filter((x) => x.statut === "ECHEC").length,
          exclus: d.filter((x) => x.statut === "EXCLU").length,
          enAttente: d.filter((x) => x.statut === "EN_ATTENTE").length,
          ouverts: d.filter((x) => x.ouvertAt).length,
          clics: d.filter((x) => x.clicAt).length,
          relances: d.filter((x) => x.relanceEnvoyeAt).length,
        },
        analyseIa: analyse,
        analyseIaAt: c.analyseIaAt,
        destinataires,
      };
    },
  },
  {
    nom: "campagnes.previewAudience",
    module: "campagnes",
    categorie: "lecture",
    description: "Compte les destinataires qu'auraient ces critères d'audience (courriel présent, désabonnés et inactifs exclus, dédoublonnés). Ne crée rien.",
    schema: { type: "object", properties: CHAMPS_AUDIENCE },
    appeler: (a) => previewAudience(criteres(a)),
  },
  // ── Brouillons (rien ne part) ───────────────────────────────────────────────
  {
    nom: "campagnes.createCampagne",
    module: "campagnes",
    categorie: "interne",
    description:
      "Crée un BROUILLON de campagne courriel avec son audience (liste des destinataires figée à la création, désabonnés exclus). N'envoie rien : le lancement se fait par campagnes.lancerCampagne. Au moins un critère d'audience est nécessaire.",
    schema: { type: "object", properties: { ...CHAMPS_CONTENU, ...CHAMPS_AUDIENCE }, required: ["nom", "sujet", "corps"] },
    appeler: (a) => createCampagne(contenu(a), criteres(a)),
  },
  {
    nom: "campagnes.updateCampagne",
    module: "campagnes",
    categorie: "interne",
    description: "Modifie le contenu d'un BROUILLON (nom, objectif, sujet, corps, HTML, relance) : seuls les champs fournis changent. L'audience ne change pas. Refusé une fois la campagne lancée ou planifiée.",
    schema: { type: "object", properties: { id: S.id("Campagne"), ...CHAMPS_CONTENU }, required: ["id"] },
    appeler: async (a) => {
      const id = str(a.id);
      const { db } = await prismaOrg();
      const c = await db.campagne.findUnique({ where: { id }, select: { nom: true, objectif: true, sujet: true, corps: true, estHtml: true, relanceJours: true, relanceSujet: true, relanceCorps: true } });
      if (!c) return { ok: false, error: "Campagne introuvable." };
      const fusion: Record<string, unknown> = { ...c };
      for (const k of Object.keys(CHAMPS_CONTENU)) if (a[k] !== undefined) fusion[k] = a[k];
      return updateCampagne(id, contenu(fusion));
    },
  },
  {
    nom: "campagnes.annulerPlanification",
    module: "campagnes",
    categorie: "interne",
    description: "Annule l'envoi PLANIFIÉ d'une campagne : elle redevient un brouillon et le travail d'envoi est annulé.",
    schema: { type: "object", properties: { id: S.id("Campagne") }, required: ["id"] },
    appeler: (a) => annulerPlanification(str(a.id)),
  },
  {
    nom: "campagnes.exclureDestinataire",
    module: "campagnes",
    categorie: "interne",
    description:
      "Exclut un destinataire de la campagne (plus de relance). desabonner=true le désabonne aussi de TOUTES les campagnes futures (CASL : client/sous-traitant marqué désabonné, partenaire passé Inactif, entreprise RBQ passée Rejetée). N'envoie rien.",
    schema: { type: "object", properties: { destinataireId: S.id("Destinataire (voir campagnes.detailCampagne)"), desabonner: S.bool("Désabonner de toutes les campagnes futures") }, required: ["destinataireId"] },
    appeler: (a) => exclureDestinataire(str(a.destinataireId), booleen(a.desabonner)),
  },
  {
    nom: "campagnes.genererCourrielIa",
    module: "campagnes",
    categorie: "interne",
    description:
      "IA PAYANTE : rédige un sujet, un corps et une relance de campagne d'après l'objectif et l'audience. Retourne le texte seulement (rien n'est enregistré ni envoyé) : le mettre ensuite dans createCampagne / updateCampagne.",
    schema: {
      type: "object",
      properties: {
        nom: S.texte("Nom de la campagne"),
        objectif: S.texte("Objectif"),
        audience: S.texte("Description de l'audience (ex. « anciens clients + partenaires de référencement »)"),
        but: S.texte("Action attendue du lecteur (répondre, prendre RDV, demander une soumission…)"),
        consignes: S.texte("Consignes de rédaction supplémentaires"),
      },
      required: ["nom", "objectif"],
    },
    appeler: (a) => genererCourrielIa({ nom: str(a.nom), objectif: str(a.objectif), audience: str(a.audience) || "anciens clients", but: strOu(a.but), consignes: strOu(a.consignes) }),
  },
  {
    nom: "campagnes.analyserCampagne",
    module: "campagnes",
    categorie: "interne",
    description: "IA PAYANTE : analyse la performance d'une campagne LANCÉE (stats + retombées dans le CRM), archive l'analyse sur la campagne et propose une relance. N'envoie rien.",
    schema: { type: "object", properties: { id: S.id("Campagne") }, required: ["id"] },
    appeler: (a) => analyserCampagne(str(a.id)),
  },
  // ── Envois ──────────────────────────────────────────────────────────────────
  {
    nom: "campagnes.envoyerTestCampagne",
    module: "campagnes",
    categorie: "sortant",
    description:
      "Envoie UN courriel de TEST (sujet préfixé « [TEST] », personnalisé avec un destinataire exemple, pied CASL) à l'adresse donnée, qui doit être celle de l'utilisateur ou d'un utilisateur actif de l'entreprise (jamais un client : refus sinon). Avec campagneId, le sujet / corps / HTML manquants sont pris du brouillon. N'affecte ni les destinataires ni le statut.",
    schema: {
      type: "object",
      properties: { email: S.texte("Adresse qui reçoit le test (la vôtre ou celle d'un utilisateur actif de l'entreprise)"), campagneId: S.id("Campagne dont on reprend le contenu (facultatif)"), sujet: S.texte("Sujet"), corps: S.texte("Corps"), estHtml: S.bool("Corps en HTML") },
      required: ["email"],
    },
    appeler: async (a) => {
      let sujet = str(a.sujet);
      let corps = typeof a.corps === "string" ? a.corps : "";
      let estHtml = a.estHtml === undefined ? undefined : booleen(a.estHtml);
      const campagneId = strOu(a.campagneId);
      if (campagneId) {
        const c = await (await prismaOrg()).db.campagne.findUnique({ where: { id: campagneId }, select: { sujet: true, corps: true, estHtml: true } });
        if (!c) return { ok: false, error: "Campagne introuvable." };
        sujet ||= c.sujet;
        corps ||= c.corps;
        estHtml ??= c.estHtml;
      }
      return envoyerTestCampagne({ email: str(a.email), sujet, corps, estHtml });
    },
  },
  {
    nom: "campagnes.lancerCampagne",
    module: "campagnes",
    categorie: "sortant",
    description:
      "LANCE l'envoi d'un brouillon à TOUS ses destinataires (par lots, ~16 courriels/min, relance automatique si prévue). Avec envoiAt dans le futur, l'envoi est PLANIFIÉ à cette heure (annulable par campagnes.annulerPlanification) ; sinon il part tout de suite. Les désabonnés sont exclus au moment de l'envoi (statut EXCLU, pas un échec) ; lien de désabonnement (pied) et bouton « Se désabonner » de Gmail / Outlook (List-Unsubscribe en un clic) ajoutés d'office ; pied LCAP adapté au destinataire (client, partenaire, sous-traitant, autre), sans adresse postale.",
    schema: { type: "object", properties: { id: S.id("Campagne"), envoiAt: S.dateHeure("Envoi planifié (facultatif ; vide = maintenant)") }, required: ["id"] },
    appeler: (a) => lancerCampagne(str(a.id), strOu(a.envoiAt) ?? null),
  },
  {
    nom: "campagnes.appliquerRelanceSuggeree",
    module: "campagnes",
    categorie: "sortant",
    description:
      "Remplace la relance de la campagne par celle suggérée par la dernière analyse IA (relance à J+5 si aucune n'était prévue). Si la campagne est TERMINÉE sans relance prévue, PLANIFIE l'envoi de cette relance demain 10 h aux non-répondants. Refusé si la relance est déjà partie. Au moment de la relance, les désabonnés et ceux qui ont écrit depuis l'envoi sont sautés (EXCLU).",
    schema: { type: "object", properties: { id: S.id("Campagne") }, required: ["id"] },
    appeler: (a) => appliquerRelanceSuggeree(str(a.id)),
  },
  {
    nom: "campagnes.deleteCampagne",
    module: "campagnes",
    categorie: "suppression",
    description: "Supprime DÉFINITIVEMENT une campagne (brouillon ou terminée) avec ses destinataires et ses statistiques ; annule ses envois en attente. Refusé pendant un envoi.",
    schema: { type: "object", properties: { id: S.id("Campagne") }, required: ["id"] },
    appeler: (a) => deleteCampagne(str(a.id)),
  },
];
