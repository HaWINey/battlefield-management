/**
 * Pont MCP — module Référencement / campagne partenaires (app/(app)/referencement/actions.ts). Voir modules/leads.ts.
 *  - updateReferrer remplace TOUS les champs du formulaire : on relit la fiche et on fusionne ;
 *  - démarrer des suivis, envoyer une entente, répondre par texto, rallumer l'IA = sortant ;
 *  - contexte métier : les NOUVEAUX contacts de partenaires sont ARRÊTÉS depuis le 2026-11-20 (seuls les partenaires
 *    déjà contactés continuent) ; les messages aux partenaires sont écrits EN TANT QUE l'admin, à la 1re personne.
 */
import {
  arreterSuiviPartenaire,
  arreterSuivisPartenaires,
  chercherPartenairesGoogle,
  createReferrer,
  deleteReferrer,
  demarrerSuiviPartenaires,
  envoyerEntentePartenaire,
  etatSuivisPartenaire,
  importerCourtiers,
  lireEtatProspection,
  marquerContactFait,
  messagesPartenaire,
  repondreTextoPartenaire,
  reglerProspection,
  reprendreIaPartenaire,
  setReferrerStatut,
  updateReferrer,
} from "@/app/(app)/referencement/actions";
import { prismaOrg } from "@/lib/organisation/db";
import { S, booleen, exigerRole, fd, liste, nombre, str, strOu, type ActionMcp } from "../types";

const STATUTS = ["NOUVEAU", "CONTACTE", "INTERESSE", "ACTIF", "INACTIF"] as const;
type Statut = (typeof STATUTS)[number];

const ARRET_NOUVEAUX =
  "⚠ Les NOUVEAUX contacts de partenaires sont ARRÊTÉS depuis le 2026-11-20 : ne l'utiliser que pour des partenaires DÉJÀ contactés (jamais pour une fiche Nouveau jamais jointe), sauf demande expresse de l'admin. Tant que la prospection des partenaires est en pause (prospection.etat), l'action REFUSE.";

const CHAMPS_PARTENAIRE = {
  nom: S.texte("Nom de la personne"),
  agence: S.texte("Agence / bannière / entreprise"),
  type: S.texte("Type de partenaire (défaut « Courtier immobilier » ; ex. Designer intérieur)"),
  phone: S.texte("Téléphone"),
  email: S.texte("Courriel"),
  ville: S.texte("Ville"),
  statut: S.choix(STATUTS, "Statut (Intéressé / Actif / Inactif arrêtent les relances automatiques)"),
  commission: S.texte("Entente de référence (commission % ou montant par client référé)"),
  nbReferences: S.nombre("Nombre de clients référés"),
  notes: S.texte("Notes"),
  rappelContactAt: S.date("Date de relance « garder le contact » (vide = aucune)"),
};

const jourQc = (d: Date | null) => (d ? new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(d) : "");

function formulairePartenaire(v: Record<string, unknown>): FormData {
  return fd({
    nom: str(v.nom),
    agence: str(v.agence),
    type: str(v.type),
    phone: str(v.phone),
    email: str(v.email),
    ville: str(v.ville),
    statut: str(v.statut) || "NOUVEAU",
    commission: str(v.commission),
    nbReferences: v.nbReferences == null || v.nbReferences === "" ? "0" : String(v.nbReferences),
    notes: typeof v.notes === "string" ? v.notes : "",
    rappelContactAt: v.rappelContactAt instanceof Date ? jourQc(v.rappelContactAt) : str(v.rappelContactAt),
  });
}

export const ACTIONS_REFERENCEMENT: ActionMcp[] = [
  // ── Lectures ────────────────────────────────────────────────────────────────
  {
    nom: "referencement.listerPartenaires",
    module: "referencement",
    outil: "partenaires_liste",
    categorie: "lecture",
    description:
      "Liste les partenaires de référencement (courtiers, designers…) : coordonnées, statut, type, commission, références, relance, intérêt, appel prévu, dernière réponse, désabonnement, nombre de réponses reçues, entente (envoyée/signée) et suivi automatique en cours. Filtres : statut, type, recherche, relances dues.",
    schema: {
      type: "object",
      properties: {
        statut: S.choix(STATUTS, "Filtre statut"),
        type: S.texte("Filtre type de partenaire"),
        recherche: S.texte("Recherche (nom, agence, ville, courriel, téléphone)"),
        relancesDues: S.bool("Seulement les relances « garder le contact » dues"),
        max: S.nombre("Nombre max (défaut 30, max 50)"),
      },
    },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const { db } = await prismaOrg();
      const q = str(a.recherche);
      const statut = strOu(a.statut);
      const type = strOu(a.type);
      const rows = await db.referrer.findMany({
        where: {
          ...(statut ? { statut: statut as Statut } : {}),
          ...(type ? { type: { equals: type, mode: "insensitive" as const } } : {}),
          ...(booleen(a.relancesDues) ? { rappelContactAt: { lte: new Date() } } : {}),
          ...(q
            ? { OR: ["nom", "agence", "ville", "email", "phone"].map((k) => ({ [k]: { contains: q, mode: "insensitive" as const } })) }
            : {}),
        },
        orderBy: [{ rappelContactAt: { sort: "asc", nulls: "last" } }, { nom: "asc" }],
        take: Math.min(Math.max(Math.round(nombre(a.max) ?? 30), 1), 50),
        select: {
          id: true, nom: true, agence: true, type: true, phone: true, email: true, ville: true, statut: true, commission: true,
          nbReferences: true, notes: true, rappelContactAt: true, dernierContactAt: true, emailOptOut: true, interesseAt: true,
          interesseMessage: true, appelPrevuAt: true, derniereReponseAt: true, website: true,
          ententes: { where: { statut: { not: "ANNULEE" } }, orderBy: { envoyeeAt: "desc" }, take: 1, select: { statut: true, envoyeeAt: true, signeeAt: true } },
        },
      });
      const ids = rows.map((r) => r.id);
      const [reponses, jobs] = await Promise.all([
        db.referrerMessage.groupBy({ by: ["referrerId"], where: { sens: "ENTRANT", referrerId: { in: ids } }, _count: { _all: true } }),
        db.scheduledJob.findMany({ where: { type: "SUIVI_PARTENAIRE", status: "PENDING" }, orderBy: { runAt: "asc" }, select: { runAt: true, payload: true } }),
      ]);
      const nbRep = new Map(reponses.map((g) => [g.referrerId, g._count._all]));
      const suivi = new Map<string, { prochaineEtape: string | null; prochainEnvoi: Date }>();
      for (const j of jobs) {
        const p = j.payload as { referrerId?: string; etape?: string } | null;
        if (p?.referrerId && !suivi.has(p.referrerId)) suivi.set(p.referrerId, { prochaineEtape: p.etape ?? null, prochainEnvoi: j.runAt });
      }
      return rows.map(({ ententes, notes, ...r }) => ({
        ...r,
        notes: notes?.slice(0, 500) ?? null,
        reponsesRecues: nbRep.get(r.id) ?? 0,
        entente: ententes[0] ?? null,
        suiviAutomatique: suivi.get(r.id) ?? null,
      }));
    },
  },
  {
    nom: "referencement.messagesPartenaire",
    module: "referencement",
    outil: "partenaire_echanges",
    categorie: "lecture",
    description: "Échanges (courriels et textos, envoyés et reçus) avec un partenaire, du plus ancien au plus récent (50 derniers), + état : relances automatiques en attente et IA coupée ou non.",
    schema: { type: "object", properties: { id: S.id("Partenaire") }, required: ["id"] },
    appeler: async (a) => {
      const id = str(a.id);
      const [messages, etat] = await Promise.all([messagesPartenaire(id), etatSuivisPartenaire(id)]);
      return { ...etat, messages: messages.slice(-50).map((m) => ({ ...m, corps: m.corps.slice(0, 3000) })) };
    },
  },
  {
    nom: "referencement.statistiques",
    module: "referencement",
    categorie: "lecture",
    description:
      "Statistiques de la campagne de référencement : entonnoir global et par type (contactés, réponses, stops, intéressés, appels, ententes envoyées / signées), par canal, réponse après quel message, délai médian, activité des 14 derniers jours, et file d'envoi (premiers messages et relances en attente).",
    schema: { type: "object", properties: {} },
    appeler: async () => {
      await exigerRole("ADMIN", "OFFICE");
      const { chargerStatsPartenaires } = await import("@/lib/partenaires/stats");
      return chargerStatsPartenaires();
    },
  },
  // ── Fiches (interne) ────────────────────────────────────────────────────────
  {
    nom: "referencement.createReferrer",
    module: "referencement",
    categorie: "interne",
    description: "Ajoute une fiche de partenaire de référencement. N'envoie rien (aucun suivi démarré).",
    schema: { type: "object", properties: CHAMPS_PARTENAIRE, required: ["nom"] },
    appeler: (a) => createReferrer(formulairePartenaire(a)),
  },
  {
    nom: "referencement.updateReferrer",
    module: "referencement",
    categorie: "interne",
    description:
      "Modifie un partenaire : seuls les champs fournis changent (les autres sont relus et gardés). Passer le statut à Intéressé / Actif / Inactif annule ses relances automatiques. N'envoie rien.",
    schema: { type: "object", properties: { id: S.id("Partenaire"), ...CHAMPS_PARTENAIRE }, required: ["id"] },
    appeler: async (a) => {
      const id = str(a.id);
      const r = await (await prismaOrg()).db.referrer.findUnique({
        where: { id },
        select: { nom: true, agence: true, type: true, phone: true, email: true, ville: true, statut: true, commission: true, nbReferences: true, notes: true, rappelContactAt: true },
      });
      if (!r) return { ok: false, error: "Partenaire introuvable." };
      const fusion: Record<string, unknown> = { ...r };
      for (const k of Object.keys(CHAMPS_PARTENAIRE)) if (a[k] !== undefined) fusion[k] = a[k];
      return updateReferrer(id, formulairePartenaire(fusion));
    },
  },
  {
    nom: "referencement.setReferrerStatut",
    module: "referencement",
    categorie: "interne",
    description: "Change le statut d'un partenaire. Intéressé / Actif / Inactif annulent ses relances automatiques.",
    schema: { type: "object", properties: { id: S.id("Partenaire"), statut: S.choix(STATUTS, "Nouveau statut") }, required: ["id", "statut"] },
    appeler: (a) => setReferrerStatut(str(a.id), str(a.statut) as Statut),
  },
  {
    nom: "referencement.marquerContactFait",
    module: "referencement",
    categorie: "interne",
    description: "« Contact fait » : horodate le dernier contact avec le partenaire et fixe la prochaine relance dans N jours (vide = aucune). N'envoie rien.",
    schema: { type: "object", properties: { id: S.id("Partenaire"), prochaineRelanceJours: S.nombre("Relance dans N jours (facultatif)") }, required: ["id"] },
    appeler: (a) => marquerContactFait(str(a.id), nombre(a.prochaineRelanceJours)),
  },
  {
    nom: "referencement.importerCourtiers",
    module: "referencement",
    categorie: "interne",
    description:
      "Lit jusqu'à 15 pages web publiques (sites de courtage, pages « notre équipe »…) en respectant robots.txt et crée une fiche Nouveau par courriel trouvé (dédoublonné). Gratuit, n'envoie rien. Rappel : les nouveaux contacts de partenaires sont arrêtés depuis le 2026-11-20 (les fiches créées ne doivent pas être contactées).",
    schema: { type: "object", properties: { urls: S.liste("Adresses des pages à lire (15 max)"), type: S.texte("Type de partenaire des fiches créées (défaut Courtier immobilier)") }, required: ["urls"] },
    appeler: (a) => importerCourtiers(liste(a.urls).join("\n"), str(a.type) || "Courtier immobilier"),
  },
  {
    nom: "referencement.arreterSuiviPartenaire",
    module: "referencement",
    categorie: "interne",
    description: "Arrête les relances automatiques (courriels + textos) d'un partenaire et sa réponse IA en attente ; ia=true coupe aussi l'IA pour lui (ses réponses iront à l'admin par texto + tâche). Réversible.",
    schema: { type: "object", properties: { id: S.id("Partenaire"), ia: S.bool("Couper aussi l'IA pour ce partenaire") }, required: ["id"] },
    appeler: (a) => arreterSuiviPartenaire(str(a.id), { ia: booleen(a.ia) }),
  },
  {
    nom: "referencement.arreterSuivisPartenaires",
    module: "referencement",
    categorie: "interne",
    description: "Lot : arrête les relances automatiques ET coupe l'IA pour plusieurs partenaires (500 max).",
    schema: { type: "object", properties: { ids: S.liste("Partenaires") }, required: ["ids"] },
    appeler: (a) => arreterSuivisPartenaires(liste(a.ids)),
  },
  {
    nom: "referencement.deleteReferrer",
    module: "referencement",
    categorie: "suppression",
    description: "Supprime DÉFINITIVEMENT un partenaire avec ses échanges et ententes ; annule ses relances et réponses IA en attente.",
    schema: { type: "object", properties: { id: S.id("Partenaire") }, required: ["id"] },
    appeler: (a) => deleteReferrer(str(a.id)),
  },
  // ── Sortant ─────────────────────────────────────────────────────────────────
  {
    nom: "referencement.chercherPartenairesGoogle",
    operateurSeulement: true,
    module: "referencement",
    categorie: "sortant",
    description:
      "Recherche de partenaires par Google Places (API PAYANTE, plafond mensuel commun à la plateforme, 100 appels par défaut ; 1 à 3 appels par recherche selon `pages`). Crée des fiches Nouveau dédoublonnées et lance la recherche de leur courriel sur leur site. N'écrit à personne. Rappel : les nouveaux contacts de partenaires sont arrêtés depuis le 2026-11-20.",
    schema: {
      type: "object",
      properties: {
        requete: S.texte("Recherche Google (ex. designer d'intérieur Lévis)"),
        type: S.texte("Type de partenaire des fiches créées (défaut Designer intérieur)"),
        pages: S.nombre("Pages de résultats (1 à 3, 1 appel payant chacune ; défaut 1)"),
      },
      required: ["requete"],
    },
    appeler: (a) => chercherPartenairesGoogle({ requete: str(a.requete), type: str(a.type), pages: nombre(a.pages) ?? 1 }),
  },
  {
    nom: "referencement.demarrerSuiviPartenaires",
    operateurSeulement: true,
    module: "referencement",
    categorie: "sortant",
    description: `Démarre le suivi automatique (4 messages courriel + texto, écrits en tant que l'admin à la 1re personne, premiers envois étalés de 3 min) pour les partenaires choisis (200 max). Admissibles : courriel ou téléphone, non désabonné, aucune réponse reçue, statut Nouveau ou Contacté, aucun suivi en cours. ${ARRET_NOUVEAUX}`,
    schema: { type: "object", properties: { ids: S.liste("Partenaires") }, required: ["ids"] },
    appeler: (a) => demarrerSuiviPartenaires(liste(a.ids)),
  },
  {
    nom: "referencement.reprendreIaPartenaire",
    operateurSeulement: true,
    module: "referencement",
    categorie: "sortant",
    description: "Rallume l'IA des partenaires pour ce partenaire : elle répondra de nouveau AUTOMATIQUEMENT à ses messages (courriel / texto, en tant que l'admin). Les relances se redémarrent à part.",
    schema: { type: "object", properties: { id: S.id("Partenaire") }, required: ["id"] },
    appeler: (a) => reprendreIaPartenaire(str(a.id)),
  },
  {
    nom: "referencement.envoyerEntentePartenaire",
    operateurSeulement: true,
    module: "referencement",
    categorie: "sortant",
    description: "Envoie par courriel (ou renvoie) l'entente de référencement à signer en ligne, avec rappels automatiques à J+5 et J+12 si elle n'est pas signée. Refusé sans courriel, si désabonné ou déjà signée.",
    schema: { type: "object", properties: { id: S.id("Partenaire") }, required: ["id"] },
    appeler: (a) => envoyerEntentePartenaire(str(a.id)),
  },
  {
    nom: "referencement.repondreTextoPartenaire",
    operateurSeulement: true,
    module: "referencement",
    categorie: "sortant",
    description:
      "Envoie un TEXTO au partenaire depuis le numéro Twilio du CRM (1200 caractères max) et annule la réponse IA en attente. Écrire EN TANT QUE l'admin, à la 1re personne (« je »), jamais « l'admin peut… », jamais de prix.",
    schema: { type: "object", properties: { id: S.id("Partenaire"), texte: S.texte("Texte du message") }, required: ["id", "texte"] },
    appeler: (a) => repondreTextoPartenaire(str(a.id), str(a.texte)),
  },
  // ── Pause de la prospection (L2A-41) ──────────────────────────────────────────
  {
    nom: "prospection.etat",
    module: "referencement",
    categorie: "lecture",
    description: "État de la prospection : « pause » (défaut) ou « active », pour les partenaires et pour les sous-traitants. En pause : importer / chercher des partenaires, démarrer leur suivi et lancer de nouvelles demandes de prix aux sous-traitants sont REFUSÉS ; les relances et réponses aux contacts déjà joints continuent.",
    schema: { type: "object", properties: {} },
    appeler: () => lireEtatProspection(),
  },
  {
    nom: "prospection.regler",
    module: "referencement",
    categorie: "interne",
    approbation: true,
    description: "Met en pause ou rouvre la prospection des NOUVEAUX contacts (ADMIN, approbation de l'admin). Décisions de l'admin en vigueur : partenaires arrêtés le 2026-11-20, sous-traitants le 2026-11-16 — ne rouvrir que sur sa demande expresse.",
    schema: {
      type: "object",
      properties: {
        domaine: S.choix(["partenaires", "sous_traitants"], "Quelle prospection"),
        actif: S.bool("true = rouvrir les nouveaux contacts, false = remettre en pause"),
      },
      required: ["domaine", "actif"],
    },
    appeler: (a) => reglerProspection(str(a.domaine) as "partenaires" | "sous_traitants", booleen(a.actif)),
  },
];
