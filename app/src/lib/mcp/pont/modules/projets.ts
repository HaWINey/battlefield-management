/**
 * Pont MCP — module projets (plan 18). Voir modules/leads.ts pour le modèle.
 * Sources : app/(app)/projets/actions.ts, projets/partage-actions.ts, projets/[id]/productivite-actions.ts,
 * projets/[id]/sous-traitants-actions.ts.
 *  - createProject / updateProject sont des formulaires COMPLETS : updateProject relit le projet et fusionne ;
 *  - notifClient (texto au client la veille des journées de chantier) = séquence automatique → entrées sortantes à part ;
 *  - les actions du portail (attitrer, partager, répondre…) exposent des données au sous-traitant → sortant.
 */
import {
  addProjectActivity,
  createDailyLog,
  createProject,
  deleteDailyLog,
  deleteProject,
  sendReviewRequest,
  setProjetAttente,
  setProjetPaye,
  setProjetPriorite,
  setProjetResponsable,
  setProjetSuivi,
  setRappelsPaiement,
  updatePhotoDates,
  updateProject,
} from "@/app/(app)/projets/actions";
import { partagerAvecSousTraitants, retirerDuPartage } from "@/app/(app)/projets/partage-actions";
import { terminerTacheProductivite } from "@/app/(app)/projets/[id]/productivite-actions";
import {
  approuverAvancement,
  attribuerSousTraitant,
  confierTachesSousTraitant,
  refuserAvancement,
  repondreSignalementSt,
  resoudreSignalementSt,
  retirerSousTraitant,
} from "@/app/(app)/projets/[id]/sous-traitants-actions";
import { modifierBudgetProjet } from "@/app/(app)/projets/budget-actions";
import { archiverProjets, changerDatesProjet, changerStatutProjets, supprimerProjetsVides } from "@/app/(app)/projets/lot-actions";
import { etatsProjets } from "@/lib/projects/tableau";
import { ajouterARetenir, modifierARetenir } from "@/app/(app)/projets/retenir-actions";
import { lireARetenir } from "@/lib/projects/a-retenir";
import { archiveCanalProjet } from "@/lib/chat/chantier";
import { enRouteProjet, enRouteRdv } from "@/app/(app)/projets/en-route-actions";
import { suiviCoutsProjet } from "@/lib/projects/suivi-couts";
import { apercuProgramme, demanderProgrammeSousTraitants, envoyerProgrammeSousTraitants, ouvrirCanalProjet, publierProgrammeProjet } from "@/app/(app)/projets/programme-actions";
import { moyenDe, programmeDuJour } from "@/lib/projects/programme";
import { jourQuebec, plusJours } from "@/lib/projects/calendrier";
import { lireBudgetProjet, type PosteAEcrire } from "@/lib/projects/budget";
import { POSTES_BUDGET } from "@/lib/projects/budget-postes";
import { prismaOrg } from "@/lib/organisation/db";
import { exigerProjetVisible } from "@/lib/securite/acces-projet";
import { filtreProjetsVisibles, rolesPour } from "@/lib/securite/permissions";
import { S, booleen, exigerRole, fd, liste, nombre, str, strOu, type ActionMcp } from "../types";

const STATUTS = ["PLANIFIE", "EN_COURS", "EN_PAUSE", "TERMINE", "ANNULE"] as const;
const ACTIVITES = ["NOTE", "APPEL", "COURRIEL", "REUNION", "AUTRE"] as const;

const CHAMPS_PROJET = {
  name: S.texte("Nom du projet"),
  clientId: S.id("Client existant (ou laisser vide et fournir newClientName pour créer le client à la volée — création seulement)"),
  status: S.choix(STATUTS, "Statut (défaut PLANIFIE)"),
  dateDebut: S.date("Début du chantier"),
  dateFin: S.date("Fin prévue"),
  budget: S.nombre("Budget ($)"),
  address: S.texte("Adresse du chantier"),
  city: S.texte("Ville"),
  lat: S.nombre("Latitude (avec lng ; sinon les coordonnées actuelles sont gardées)"),
  lng: S.nombre("Longitude"),
  responsableId: S.id("Utilisateur responsable (chargé de projet)"),
  description: S.texte("Description"),
  heureArrivee: S.texte("Heure d'arrivée de l'équipe HH:MM (défaut 07:00)"),
};
const CHAMPS_NOUVEAU_CLIENT = {
  newClientName: S.texte("Nom du nouveau client (si clientId est vide)"),
  newClientPhone: S.texte("Téléphone du nouveau client"),
  newClientEmail: S.texte("Courriel du nouveau client"),
};

const jour = (v: unknown): string => (v instanceof Date ? v.toISOString().slice(0, 10) : str(v));
const chiffre = (v: unknown): string => (v == null || v === "" ? "" : String(v));

function formulaireProjet(v: Record<string, unknown>, notifClient: boolean): FormData {
  const nouveau = !str(v.clientId) && !!str(v.newClientName);
  return fd({
    name: str(v.name),
    clientId: nouveau ? "__nouveau__" : str(v.clientId),
    newClientName: str(v.newClientName),
    newClientPhone: str(v.newClientPhone),
    newClientEmail: str(v.newClientEmail),
    status: str(v.status) || "PLANIFIE",
    dateDebut: jour(v.dateDebut),
    dateFin: jour(v.dateFin),
    budget: chiffre(v.budget),
    address: str(v.address),
    city: str(v.city),
    lat: chiffre(v.lat),
    lng: chiffre(v.lng),
    responsableId: str(v.responsableId),
    description: str(v.description),
    notifClient,
    heureArrivee: str(v.heureArrivee) || "07:00",
  });
}

/** updateProject avec fusion : relit le projet, garde tout ce qui n'est pas fourni. */
async function modifierProjet(a: Record<string, unknown>, notif?: boolean) {
  const id = str(a.id);
  const { db } = await prismaOrg();
  const p = await db.project.findUnique({ where: { id } });
  if (!p) return { ok: false, error: "Projet introuvable." };
  const fusion: Record<string, unknown> = {
    name: p.name,
    clientId: p.clientId,
    status: p.status,
    dateDebut: p.dateDebut,
    dateFin: p.dateFin,
    budget: p.budget == null ? null : Number(p.budget),
    address: p.address,
    city: p.city,
    responsableId: p.responsableId,
    description: p.description,
    heureArrivee: p.heureArrivee,
    // lat/lng : absents = coordonnées gardées par l'action.
  };
  for (const k of Object.keys(CHAMPS_PROJET)) if (a[k] !== undefined) fusion[k] = a[k];
  return updateProject(id, formulaireProjet(fusion, notif ?? p.notifClient));
}

export const ACTIONS_PROJETS: ActionMcp[] = [
  // ── Fiche projet ────────────────────────────────────────────────────────────────────────────
  {
    nom: "projets.createProject",
    module: "projets",
    categorie: "interne",
    description:
      "Crée un projet (chantier) pour un client existant, ou crée le client à la volée (newClientName). Les textos automatiques au client la veille des journées de chantier sont DÉSACTIVÉS ; pour les activer : projets.createProjectAvecNotifClient.",
    schema: { type: "object", properties: { ...CHAMPS_PROJET, ...CHAMPS_NOUVEAU_CLIENT }, required: ["name"] },
    appeler: (a) => createProject(formulaireProjet(a, false)),
  },
  {
    nom: "projets.createProjectAvecNotifClient",
    module: "projets",
    categorie: "sortant",
    description:
      "Crée un projet AVEC les avis chantier au client activés : texto automatique la veille de chaque journée travaillée (tâches du Gantt) annonçant l'heure d'arrivée de l'équipe.",
    schema: { type: "object", properties: { ...CHAMPS_PROJET, ...CHAMPS_NOUVEAU_CLIENT }, required: ["name"] },
    appeler: (a) => createProject(formulaireProjet(a, true)),
  },
  {
    nom: "projets.updateProject",
    module: "projets",
    categorie: "interne",
    description:
      "Modifie un projet : seuls les champs fournis changent (les autres sont relus et gardés). Ne change pas l'état des avis chantier au client (voir projets.activerNotifClient / projets.desactiverNotifClient). Une adresse sans lat/lng garde les anciennes coordonnées. Un changement de dates passe par la même règle que projets.changerDates (plan ou travaux glissés, fin recalculée).",
    schema: { type: "object", properties: { id: S.id("Projet"), ...CHAMPS_PROJET }, required: ["id"] },
    appeler: (a) => modifierProjet(a),
  },
  {
    nom: "projets.activerNotifClient",
    module: "projets",
    categorie: "sortant",
    description: "Active les avis chantier au client du projet : texto automatique la veille de chaque journée travaillée avec l'heure d'arrivée.",
    schema: { type: "object", properties: { id: S.id("Projet") }, required: ["id"] },
    appeler: (a) => modifierProjet({ id: a.id }, true),
  },
  {
    nom: "projets.desactiverNotifClient",
    module: "projets",
    categorie: "interne",
    description: "Désactive les avis chantier automatiques au client du projet (plus aucun texto la veille).",
    schema: { type: "object", properties: { id: S.id("Projet") }, required: ["id"] },
    appeler: (a) => modifierProjet({ id: a.id }, false),
  },
  {
    nom: "projets.deleteProject",
    module: "projets",
    categorie: "suppression",
    description:
      "Supprime DÉFINITIVEMENT un projet : tâches du Gantt, journal, activités et documents du projet (fichiers effacés du disque) partent avec ; les devis sont seulement détachés. REFUSÉ si le projet a des factures clients, des heures pointées, des factures fournisseurs, des dépenses, une soumission signée ou acceptée, un avenant signé ou accepté, ou un contrat signé : l'archiver alors avec projets.archiver. Irréversible — préférer le statut ANNULE.",
    schema: { type: "object", properties: { id: S.id("Projet") }, required: ["id"] },
    appeler: (a) => deleteProject(str(a.id)),
  },
  {
    nom: "projets.setProjetResponsable",
    module: "projets",
    categorie: "interne",
    description: "Change le responsable (chargé) du projet ; sa tâche de suivi le suit. userId vide = personne.",
    schema: { type: "object", properties: { id: S.id("Projet"), userId: S.id("Utilisateur (vide = personne)") }, required: ["id"] },
    appeler: (a) => setProjetResponsable(str(a.id), strOu(a.userId) ?? null),
  },
  {
    nom: "projets.setProjetSuivi",
    module: "projets",
    categorie: "interne",
    description: "Fixe le prochain suivi du projet (UNE tâche « Suivi projet » au responsable) avec une note, ou le retire (le vide).",
    schema: { type: "object", properties: { id: S.id("Projet"), le: S.dateHeure("Date du suivi (vide = retirer)"), note: S.texte("Note") }, required: ["id"] },
    appeler: (a) => setProjetSuivi(str(a.id), strOu(a.le) ?? null, strOu(a.note) ?? null),
  },
  {
    nom: "projets.setProjetAttente",
    module: "projets",
    categorie: "interne",
    description: "Marque le projet « en attente » du CLIENT, d'un FOURNISSEUR ou de NOUS (avec une note), ou retire l'attente (de vide).",
    schema: {
      type: "object",
      properties: { id: S.id("Projet"), de: S.choix(["CLIENT", "FOURNISSEUR", "NOUS", ""], "Qui on attend ; vide = plus d'attente"), note: S.texte("Note") },
      required: ["id"],
    },
    appeler: (a) => setProjetAttente(str(a.id), (str(a.de) || null) as "CLIENT" | "FOURNISSEUR" | "NOUS" | null, strOu(a.note) ?? null),
  },
  {
    nom: "projets.setProjetPriorite",
    module: "projets",
    categorie: "interne",
    description: "Change la priorité du projet (NORMALE, HAUTE, CHAUD).",
    schema: { type: "object", properties: { id: S.id("Projet"), priorite: S.choix(["NORMALE", "HAUTE", "CHAUD"], "Priorité") }, required: ["id", "priorite"] },
    appeler: (a) => setProjetPriorite(str(a.id), str(a.priorite) as "NORMALE" | "HAUTE" | "CHAUD"),
  },
  {
    nom: "projets.addProjectActivity",
    module: "projets",
    categorie: "interne",
    description: "Ajoute une activité au fil du projet (NOTE, APPEL, COURRIEL, REUNION, AUTRE). N'envoie rien.",
    schema: { type: "object", properties: { id: S.id("Projet"), contenu: S.texte("Contenu"), type: S.choix(ACTIVITES, "Type (défaut NOTE)") }, required: ["id", "contenu"] },
    appeler: (a) => addProjectActivity(str(a.id), fd({ contenu: str(a.contenu), type: str(a.type) || "NOTE" })),
  },
  {
    nom: "projets.createDailyLog",
    module: "projets",
    outil: "journal_chantier_ajouter",
    categorie: "interne",
    description: "Ajoute une entrée au journal de chantier du projet (date, météo, équipe présente, travaux réalisés, heures). N'envoie rien.",
    schema: {
      type: "object",
      properties: {
        projectId: S.id("Projet"),
        date: S.date("Date de la journée"),
        meteo: S.texte("Météo"),
        equipePresente: S.texte("Équipe présente"),
        travauxRealises: S.texte("Travaux réalisés"),
        heures: S.nombre("Heures travaillées"),
      },
      required: ["projectId", "date"],
    },
    appeler: (a) =>
      createDailyLog(
        str(a.projectId),
        fd({ date: str(a.date), meteo: str(a.meteo), equipePresente: str(a.equipePresente), travauxRealises: str(a.travauxRealises), heures: chiffre(a.heures) }),
      ),
  },
  {
    nom: "projets.deleteDailyLog",
    module: "projets",
    categorie: "suppression",
    description: "Supprime définitivement une entrée du journal de chantier.",
    schema: { type: "object", properties: { logId: S.id("Entrée du journal"), projectId: S.id("Projet") }, required: ["logId", "projectId"] },
    appeler: (a) => deleteDailyLog(str(a.logId), str(a.projectId)),
  },
  {
    nom: "projets.updatePhotoDates",
    module: "projets",
    categorie: "interne",
    description: "Change la date de prise de vue d'une ou plusieurs photos de la chronologie du projet.",
    schema: {
      type: "object",
      properties: {
        projectId: S.id("Projet"),
        photos: {
          type: "array",
          description: "Photos à redater : { id (document), date ISO AVEC fuseau, ex. 2026-11-20T10:00:00-05:00 }",
          items: { type: "object", properties: { id: { type: "string" }, date: { type: "string" } }, required: ["id", "date"] },
        },
      },
      required: ["projectId", "photos"],
    },
    appeler: (a) =>
      updatePhotoDates(
        str(a.projectId),
        (Array.isArray(a.photos) ? a.photos : []).map((p: Record<string, unknown>) => ({ id: str(p.id), date: str(p.date) })),
      ),
  },
  // ── Paiement et avis ────────────────────────────────────────────────────────────────────────
  {
    nom: "projets.setProjetPaye",
    module: "projets",
    categorie: "argent",
    description: "Marque le projet payé (coupe les rappels de paiement) ou non payé.",
    schema: { type: "object", properties: { id: S.id("Projet"), paye: S.bool("true = payé, false = non payé") }, required: ["id", "paye"] },
    appeler: (a) => setProjetPaye(str(a.id), booleen(a.paye)),
  },
  {
    nom: "projets.activerRappelsPaiement",
    module: "projets",
    categorie: "sortant",
    description: "Active les rappels de paiement hebdomadaires au client (1er rappel dans 7 jours, jusqu'au paiement).",
    schema: { type: "object", properties: { id: S.id("Projet") }, required: ["id"] },
    appeler: (a) => setRappelsPaiement(str(a.id), true),
  },
  {
    nom: "projets.desactiverRappelsPaiement",
    module: "projets",
    categorie: "interne",
    description: "Désactive les rappels de paiement au client (rappels planifiés annulés).",
    schema: { type: "object", properties: { id: S.id("Projet") }, required: ["id"] },
    appeler: (a) => setRappelsPaiement(str(a.id), false),
  },
  {
    nom: "projets.sendReviewRequest",
    module: "projets",
    categorie: "sortant",
    // Lien d'avis = GOOGLE_REVIEW_URL du .env (fiche Google de Exemple), pas celui de l'entreprise.
    operateurSeulement: true,
    description: "Envoie au client la demande d'avis Google (texto + courriel avec le lien) et le note au fil du projet. Une seule fois par projet (déjà envoyée → refus avec la date), seulement entre 9 h et 20 h (heure de Québec, hors heures de silence : sinon refus, réessayer le lendemain) ; un texto ou courriel refusé par la garde d'envoi (client désabonné) est dit en clair.",
    schema: { type: "object", properties: { id: S.id("Projet") }, required: ["id"] },
    appeler: (a) => sendReviewRequest(str(a.id)),
  },
  // ── Productivité (estimation V2) ────────────────────────────────────────────────────────────
  {
    nom: "projets.terminerTacheProductivite",
    module: "projets",
    categorie: "interne",
    description:
      "Termine une tâche du Gantt issue d'une estimation V2 : quantité réalisée + facteurs rencontrés → progression 100 % et observation de productivité (quantité / heures pointées sur la tâche) qui calibre l'estimateur.",
    schema: {
      type: "object",
      properties: {
        scheduleTaskId: S.id("Tâche du Gantt"),
        quantiteRealisee: S.nombre("Quantité réalisée (dans l'unité de la tâche)"),
        facteurs: S.liste("Facteurs rencontrés, format CODE:choix (ex. ACCES:difficile), max 10"),
      },
      required: ["scheduleTaskId", "quantiteRealisee"],
    },
    appeler: (a) => terminerTacheProductivite(str(a.scheduleTaskId), { quantiteRealisee: nombre(a.quantiteRealisee) ?? NaN, facteurs: liste(a.facteurs) }),
  },
  // ── Portail des sous-traitants (côté projet) ────────────────────────────────────────────────
  {
    nom: "portail.attribuer",
    module: "projets",
    categorie: "sortant",
    description:
      "Attitre un sous-traitant au projet : il voit ce chantier dans son portail (tâches confiées, documents partagés) entre debut et fin. La conformité est seulement notée au journal.",
    schema: {
      type: "object",
      properties: { projectId: S.id("Projet"), sousTraitantId: S.id("Sous-traitant"), debut: S.date("Début de l'accès (défaut aujourd'hui)"), fin: S.date("Fin de l'accès (vide = sans fin)") },
      required: ["projectId", "sousTraitantId"],
    },
    appeler: (a) => attribuerSousTraitant(str(a.projectId), str(a.sousTraitantId), str(a.debut), str(a.fin)),
  },
  {
    nom: "portail.retirer",
    module: "projets",
    categorie: "interne",
    description: "Retire l'accès d'un sous-traitant attitré au projet (attribution fermée, il ne voit plus le chantier).",
    schema: { type: "object", properties: { attributionId: S.id("Attribution (voir projets.sousTraitantsProjet)") }, required: ["attributionId"] },
    appeler: (a) => retirerSousTraitant(str(a.attributionId)),
  },
  {
    nom: "portail.confierTaches",
    module: "projets",
    categorie: "sortant",
    description: "Confie au sous-traitant EXACTEMENT ces tâches du Gantt du projet (visibles dans son portail) ; ses autres tâches du projet lui sont retirées.",
    schema: {
      type: "object",
      properties: { projectId: S.id("Projet"), sousTraitantId: S.id("Sous-traitant"), taskIds: S.liste("Tâches du Gantt confiées (liste complète)") },
      required: ["projectId", "sousTraitantId", "taskIds"],
    },
    appeler: (a) => confierTachesSousTraitant(str(a.projectId), str(a.sousTraitantId), liste(a.taskIds)),
  },
  {
    nom: "portail.approuver",
    module: "projets",
    categorie: "interne",
    description: "Approuve une déclaration d'avancement d'un sous-traitant : la progression déclarée est recopiée dans la tâche du Gantt.",
    schema: { type: "object", properties: { declarationId: S.id("Déclaration d'avancement") }, required: ["declarationId"] },
    appeler: (a) => approuverAvancement(str(a.declarationId)),
  },
  {
    nom: "portail.refuser",
    module: "projets",
    categorie: "sortant",
    description: "Refuse une déclaration d'avancement ; le motif est affiché au sous-traitant dans son portail.",
    schema: { type: "object", properties: { declarationId: S.id("Déclaration d'avancement"), motif: S.texte("Pourquoi (le sous-traitant le verra)") }, required: ["declarationId", "motif"] },
    appeler: (a) => refuserAvancement(str(a.declarationId), str(a.motif)),
  },
  {
    nom: "portail.repondreSignalement",
    module: "projets",
    categorie: "sortant",
    description: "Répond à un signalement de chantier d'un sous-traitant (message visible dans son portail).",
    schema: { type: "object", properties: { signalementId: S.id("Signalement"), texte: S.texte("Réponse") }, required: ["signalementId", "texte"] },
    appeler: (a) => repondreSignalementSt(str(a.signalementId), str(a.texte)),
  },
  {
    nom: "portail.resoudreSignalement",
    module: "projets",
    categorie: "interne",
    description: "Marque un signalement de chantier d'un sous-traitant comme réglé.",
    schema: { type: "object", properties: { signalementId: S.id("Signalement") }, required: ["signalementId"] },
    appeler: (a) => resoudreSignalementSt(str(a.signalementId)),
  },
  {
    nom: "portail.partagerDocument",
    module: "projets",
    categorie: "sortant",
    description:
      "Partage un document du projet avec les sous-traitants attitrés (déplacé dans le dossier partagé du projet, visible dans leur portail). Une soumission ou une facture exige confirme = true.",
    schema: {
      type: "object",
      properties: { projectId: S.id("Projet"), documentId: S.id("Document"), confirme: S.bool("Confirmer le partage d'une soumission / facture") },
      required: ["projectId", "documentId"],
    },
    appeler: (a) => partagerAvecSousTraitants(str(a.projectId), str(a.documentId), booleen(a.confirme)),
  },
  {
    nom: "portail.retirerPartage",
    module: "projets",
    categorie: "interne",
    description: "Retire un document du partage avec les sous-traitants (remis dans son dossier d'avant).",
    schema: { type: "object", properties: { projectId: S.id("Projet"), documentId: S.id("Document") }, required: ["projectId", "documentId"] },
    appeler: (a) => retirerDuPartage(str(a.projectId), str(a.documentId)),
  },
  // ── Liste des projets : où en est chaque chantier, actions rapides ──────────────────────────────
  {
    nom: "projets.tableau",
    module: "projets",
    outil: "projets_tableau",
    categorie: "lecture",
    description:
      "Où en est chaque projet, déduit des données : étape (à planifier, dépôt attendu, date à confirmer, matériel à commander, prêt à démarrer, en chantier « jour 2 de 4 », à clôturer, à facturer, à encaisser, payé), avancée en % (avanceeSource « dates » = estimée d'après les jours écoulés faute de tâches avancées), prochaine action avec son échéance, alertes (retard, dépôt non reçu, achats ou tâches en retard), prix de vente HT, coût prévu et marge prévue (si budget interne), et si le projet peut être supprimé (sinon : archiver). Par défaut : projets actifs non archivés. statut filtre par statut ; archives: true montre les archivés.",
    schema: { type: "object", properties: { statut: S.choix(STATUTS, "Ne montrer que ce statut"), archives: S.bool("true = projets archivés seulement") } },
    appeler: async (a) => {
      const user = await exigerRole(...rolesPour("projets", "lire"));
      const { db } = await prismaOrg();
      const statut = strOu(a.statut);
      const projets = await db.project.findMany({
        where: { ...filtreProjetsVisibles(user), archivedAt: booleen(a.archives) ? { not: null } : null, ...(statut ? { status: statut as (typeof STATUTS)[number] } : booleen(a.archives) ? {} : { status: { notIn: ["TERMINE", "ANNULE"] } }) },
        select: { id: true, name: true, status: true, dateDebut: true, dateFin: true, paye: true, client: { select: { name: true } }, responsable: { select: { name: true } } },
        orderBy: { updatedAt: "desc" }, take: 100,
      });
      const etats = await etatsProjets(projets.map((p) => p.id));
      const finance = ["SUPERADMIN", "ADMIN", "OFFICE"].includes(user.role);
      return projets.map((p) => {
        const e = etats.get(p.id);
        return {
          id: p.id, nom: p.name, client: p.client.name, statut: p.status, responsable: p.responsable?.name ?? null, dateDebut: p.dateDebut?.toISOString().slice(0, 10) ?? null, dateFin: p.dateFin?.toISOString().slice(0, 10) ?? null, paye: p.paye,
          etape: e?.libelle ?? null, detail: e?.detail ?? null, avancee: e?.avancee ?? null, avanceeSource: e?.avanceeSource ?? null, enRetard: e?.enRetard ?? false, prochaineAction: e?.prochaine ?? null, alertes: e?.alertes ?? [],
          ...(finance && e ? { revenuHT: e.revenuHT, sourceRevenu: e.sourceRevenu, coutPrevu: e.coutPrevu, margePrevue: e.margePrevue } : {}),
          supprimable: e?.supprimable ?? false,
        };
      });
    },
  },
  {
    nom: "projets.changerStatut",
    module: "projets",
    categorie: "interne",
    description: "Change le statut d'un ou de plusieurs projets (PLANIFIE, EN_COURS, EN_PAUSE, TERMINE, ANNULE). N'avise personne.",
    schema: { type: "object", properties: { ids: S.liste("Projets"), statut: S.choix(STATUTS, "Nouveau statut") }, required: ["ids", "statut"] },
    appeler: (a) => changerStatutProjets(liste(a.ids), str(a.statut) as (typeof STATUTS)[number]),
  },
  {
    nom: "projets.archiver",
    module: "projets",
    categorie: "interne",
    description: "Archive (archiver: true, défaut) ou restaure (false) des projets : retirés de la liste des projets, rien n'est supprimé. À préférer à la suppression pour tout projet qui a un historique.",
    schema: { type: "object", properties: { ids: S.liste("Projets"), archiver: S.bool("true = archiver (défaut), false = restaurer") }, required: ["ids"] },
    appeler: (a) => archiverProjets(liste(a.ids), a.archiver === undefined ? true : booleen(a.archiver)),
  },
  {
    nom: "projets.supprimerVides",
    module: "projets",
    categorie: "suppression",
    description: "Supprime DÉFINITIVEMENT des projets sans facture, heure pointée, facture fournisseur, dépense, soumission / avenant / contrat signé (tâches, liste d'achat, documents partent avec ; soumissions détachées). Un projet qui a un historique est refusé : l'archiver (projets.archiver). Irréversible.",
    schema: { type: "object", properties: { ids: S.liste("Projets") }, required: ["ids"] },
    appeler: (a) => supprimerProjetsVides(liste(a.ids)),
  },
  {
    nom: "projets.changerDates",
    module: "projets",
    categorie: "interne",
    description: "Change les dates d'un projet (AAAA-MM-JJ). Même règle que le formulaire du projet et projet_date_debut : tant que le projet n'est ni TERMINE ni ANNULE, la date de début fait glisser en jours ouvrables ce qui n'est pas fait (tout le plan s'il est généré, et la fin est alors celle du plan ; sinon les tâches non terminées, achats à faire, équipement et à-faire datés, et la fin suit les travaux si elle n'est pas fournie). Projet terminé ou annulé : les dates sont seulement écrites. Renvoie un résumé (« 12 tâche(s), 3 achat(s) déplacé(s) ») et les alertes. N'avise pas le client.",
    schema: { type: "object", properties: { id: S.id("Projet"), dateDebut: S.date("Début"), dateFin: S.date("Fin prévue (si le plan est généré, la fin du plan l'emporte et une alerte le dit)") }, required: ["id", "dateDebut"] },
    appeler: (a) => changerDatesProjet(str(a.id), strOu(a.dateDebut) ?? null, strOu(a.dateFin) ?? null),
  },
  // ── Programme de chantier : qui fait quoi, canal de chat du chantier, texto aux sous-traitants ─────
  {
    nom: "projets.programme",
    module: "projets",
    outil: "programme_chantier",
    categorie: "lecture",
    description:
      "Programme d'une journée (défaut : demain), par personne : employés assignés aux tâches du Gantt et sous-traitants attitrés, avec les chantiers, adresses, heure d'arrivée, tâches, équipement, et par où chacun est joint (chat du chantier, texto, ou aucun moyen). projectId limite à un projet. Pour assigner quelqu'un : schedule.updateTask (assignedToUserId) ou schedule.assignResource ; pour un sous-traitant : portail.attribuer / portail.confier-taches.",
    schema: { type: "object", properties: { jour: S.date("Jour (défaut : demain)"), projectId: S.id("Projet (facultatif)") } },
    appeler: async (a) => {
      const user = await exigerRole("ADMIN", "OFFICE");
      const projectId = strOu(a.projectId);
      if (projectId) await exigerProjetVisible(user, projectId);
      const jour = strOu(a.jour) ?? plusJours(jourQuebec(new Date()), 1);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(jour)) return { ok: false, error: "Date invalide (AAAA-MM-JJ attendu)." };
      const dest = await programmeDuJour(jour, projectId ? { projectId } : {});
      return { jour, personnes: dest.map((d) => ({ type: d.type, nom: d.nom, moyen: moyenDe(d), telephone: d.telephone, chantiers: d.chantiers })) };
    },
  },
  {
    nom: "projets.programmePublier",
    module: "projets",
    outil: "programme_publier",
    categorie: "interne",
    description:
      "Publie le programme d'une journée dans le CANAL DE CHAT du chantier (créé au besoin, équipe assignée ajoutée et mentionnée : elle reçoit une notification) ; un employé assigné sans compte mais avec un cellulaire reçoit un texto. Interne à l'équipe. Les sous-traitants ne reçoivent rien ici : projets.programmeSousTraitants (approbation).",
    schema: { type: "object", properties: { projectId: S.id("Projet"), jour: S.date("Jour du programme") }, required: ["projectId", "jour"] },
    appeler: (a) => publierProgrammeProjet(str(a.projectId), str(a.jour)),
  },
  {
    nom: "projets.programmeApercu",
    module: "projets",
    categorie: "lecture",
    description: "Aperçu du programme d'un projet pour un jour : chaque personne, par où elle sera jointe et le texte exact de son texto (un sous-traitant voit le nom neutre « Chantier <n°> · <ville> », jamais le nom du client). Rien n'est envoyé.",
    schema: { type: "object", properties: { projectId: S.id("Projet"), jour: S.date("Jour") }, required: ["projectId", "jour"] },
    appeler: (a) => apercuProgramme(str(a.projectId), str(a.jour)),
  },
  {
    nom: "projets.canalChantier",
    module: "projets",
    categorie: "interne",
    description: "Ouvre (ou crée) le canal de chat réservé à un chantier et y ajoute le responsable et les personnes assignées aux tâches. Rien n'est publié. Retourne le lien du canal.",
    schema: { type: "object", properties: { projectId: S.id("Projet") }, required: ["projectId"] },
    appeler: (a) => ouvrirCanalProjet(str(a.projectId)),
  },
  {
    nom: "projets.programmeSousTraitants",
    module: "projets",
    categorie: "sortant",
    description: "Envoie par texto leur programme du jour aux sous-traitants attitrés au projet (nom neutre « Chantier <n°> · <ville> », jamais le nom du client ; adresse, heure d'arrivée, tâches confiées, lien du portail ; jamais de prix). Sortant : approbation.",
    schema: { type: "object", properties: { projectId: S.id("Projet"), jour: S.date("Jour du programme") }, required: ["projectId", "jour"] },
    appeler: (a) => envoyerProgrammeSousTraitants(str(a.projectId), str(a.jour)),
  },
  {
    nom: "projets.programmeDemander",
    module: "projets",
    categorie: "interne",
    description: "Crée la demande d'approbation du texto de programme aux sous-traitants d'un projet (bouton de l'interface). Rien ne part. Par le connecteur, appeler plutôt projets.programmeSousTraitants.",
    schema: { type: "object", properties: { projectId: S.id("Projet"), jour: S.date("Jour du programme") }, required: ["projectId", "jour"] },
    appeler: (a) => demanderProgrammeSousTraitants(str(a.projectId), str(a.jour)),
  },
  // ── « En route » : texto au client avec l'heure d'arrivée ───────────────────────────────────────
  {
    nom: "en-route.projet",
    module: "projets",
    categorie: "sortant",
    description: "Texte le client d'un chantier : « nous sommes en route, arrivée prévue vers HH h MM (dans environ N minutes) », en français, sans prix. Sortant : approbation. Pas deux fois en 20 minutes.",
    schema: { type: "object", properties: { projectId: S.id("Projet"), minutes: S.nombre("Arrivée dans combien de minutes (1 à 180)") }, required: ["projectId", "minutes"] },
    appeler: (a) => enRouteProjet(str(a.projectId), nombre(a.minutes) ?? 0),
  },
  {
    nom: "en-route.rdv",
    module: "projets",
    categorie: "sortant",
    description: "Texte un lead avant un rendez-vous : « nous sommes en route, arrivée prévue vers HH h MM », en français, sans prix (le texto paraît dans sa conversation). Sortant : approbation.",
    schema: { type: "object", properties: { leadId: S.id("Lead"), minutes: S.nombre("Arrivée dans combien de minutes (1 à 180)") }, required: ["leadId", "minutes"] },
    appeler: (a) => enRouteRdv(str(a.leadId), nombre(a.minutes) ?? 0),
  },
  {
    nom: "projets.conversationChantier",
    module: "projets",
    categorie: "lecture",
    description:
      "Conversation complète du chat d'un chantier (canal du projet), dans l'ordre : qui, quand, texte, fichiers joints — y compris quand le projet et son canal sont archivés (la conversation est gardée pour relecture et analyse). `depuis` (date AAAA-MM-JJ) limite aux messages à partir de ce jour. Interne à l'équipe.",
    schema: { type: "object", properties: { projectId: S.id("Projet"), depuis: S.date("Seulement les messages à partir de ce jour") }, required: ["projectId"] },
    appeler: async (a) => {
      const user = await exigerRole("ADMIN", "OFFICE");
      const projectId = str(a.projectId);
      await exigerProjetVisible(user, projectId);
      const c = await archiveCanalProjet(projectId);
      if (!c) return { ok: false, error: "Ce chantier n'a pas de canal de chat." };
      const depuis = strOu(a.depuis);
      return depuis ? { ...c, messages: c.messages.filter((m) => m.le >= depuis) } : c;
    },
  },
  // ── À retenir / à surveiller sur un chantier ─────────────────────────────────────────────────────
  {
    nom: "projets.aRetenirAjouter",
    module: "projets",
    outil: "projet_a_retenir",
    categorie: "interne",
    description:
      "Ajoute un point « à retenir / à surveiller » sur un chantier (ex. « chien dans la cour », « tuyau de gaz derrière le mur nord », « cliente travaille de nuit : pas de bruit avant 9 h »). important: true = danger ou à ne surtout pas oublier (en rouge, en premier). L'équipe le voit en haut de la fiche, dans son programme et sur « Ma journée ». Interne. Les points existants se lisent avec projets.aRetenir.",
    schema: { type: "object", properties: { projectId: S.id("Projet"), texte: S.texte("Ce qu'il faut retenir (300 caractères au plus)"), important: S.bool("Important / danger") }, required: ["projectId", "texte"] },
    appeler: (a) => ajouterARetenir(str(a.projectId), str(a.texte), booleen(a.important)),
  },
  {
    nom: "projets.aRetenirModifier",
    module: "projets",
    categorie: "interne",
    description: "Modifie un point « à retenir » d'un chantier (texte, important) ou le retire (retirer: true). Identifiant du point : voir projets.aRetenir.",
    schema: { type: "object", properties: { projectId: S.id("Projet"), id: S.id("Point à retenir"), texte: S.texte("Nouveau texte"), important: S.bool("Important / danger"), retirer: S.bool("true = retirer le point") }, required: ["projectId", "id"] },
    appeler: (a) => modifierARetenir(str(a.projectId), str(a.id), { ...(a.texte !== undefined ? { texte: str(a.texte) } : {}), ...(a.important !== undefined ? { important: booleen(a.important) } : {}), ...(booleen(a.retirer) ? { retirer: true } : {}) }),
  },
  {
    nom: "projets.aRetenir",
    module: "projets",
    categorie: "lecture",
    description: "Points « à retenir / à surveiller » d'un chantier (texte, important, par qui, quand).",
    schema: { type: "object", properties: { projectId: S.id("Projet") }, required: ["projectId"] },
    appeler: async (a) => {
      const user = await exigerRole(...rolesPour("projets", "lire"));
      const projectId = str(a.projectId);
      await exigerProjetVisible(user, projectId);
      const { db } = await prismaOrg();
      const p = await db.project.findUnique({ where: { id: projectId }, select: { aRetenir: true } });
      return p ? lireARetenir(p.aRetenir) : { ok: false, error: "Projet introuvable." };
    },
  },
  // ── Budget interne (coût prévu par poste, séparé du prix de vente de la soumission) ───────────
  {
    nom: "projets.budgetModifier",
    module: "projets",
    outil: "budget_projet_modifier",
    categorie: "interne",
    description:
      "Écrit le BUDGET INTERNE d'un projet : ce que l'entreprise pense réellement dépenser, poste par poste, séparé du prix de vente de la soumission. C'est lui qui remplit la colonne « Prévu » de la carte « Prévu vs réel » ; un poste non budgété garde la valeur de la soumission (montrée, mais non comptée dans le coût prévu dès qu'un budget interne existe). Postes : " +
      POSTES_BUDGET.join(", ") +
      ". HEURES prend « heures » (heures-personnes, pas un montant) ; les autres prennent « montant » ($ avant taxes). Heures budgétées sans MAIN_OEUVRE = heures × taux horaire coût. MATERIAUX avec materiauxDepuisListeAchat: true suit la liste d'achat du projet (articles non annulés) + « ajustement » (coussin fixe, facultatif). montant ou heures à null = retirer le poste (retour au repli sur la soumission). remplacer: true efface les postes non fournis (défaut : fusion). Met à jour le budget du projet (total des postes) et la marge prévue (prix de vente de la soumission − coût prévu). Interne : rien n'est envoyé au client. Retourne le budget complet (voir budget_projet).",
    schema: {
      type: "object",
      properties: {
        projectId: S.id("Projet"),
        postes: {
          type: "array",
          description: "Postes à écrire",
          items: {
            type: "object",
            properties: {
              poste: S.choix(POSTES_BUDGET, "Poste"),
              montant: { type: ["number", "null"], description: "Montant prévu en $ avant taxes (tous les postes sauf HEURES) ; null = retirer le poste" },
              heures: { type: ["number", "null"], description: "Poste HEURES : heures-personnes prévues ; null = retirer le poste" },
              materiauxDepuisListeAchat: S.bool("Poste MATERIAUX : le montant suit la liste d'achat du projet"),
              ajustement: S.nombre("Poste MATERIAUX lié à la liste d'achat : montant fixe ajouté (ex. 100 de coussin)"),
              note: S.texte("Note interne sur ce poste"),
            },
            required: ["poste"],
          },
        },
        remplacer: S.bool("true = efface les postes non fournis ; défaut false = fusion"),
      },
      required: ["projectId", "postes"],
    },
    appeler: (a) => modifierBudgetProjet(str(a.projectId), (Array.isArray(a.postes) ? a.postes : []) as PosteAEcrire[], booleen(a.remplacer)),
  },
  {
    nom: "projets.budget",
    module: "projets",
    outil: "budget_projet",
    categorie: "lecture",
    description:
      "Budget d'un projet par poste : prévu INTERNE (budget interne), prévu de la SOUMISSION (estimation de la soumission acceptée) et RÉEL (heures pointées, dépenses et factures fournisseurs, frais fixes par jour pointé), avec la source de chaque ligne (budget / soumission), le coût prévu, le prix de vente avant taxes et la marge prévue (montant et %). Avec un budget interne, le coût prévu ne compte que les postes budgétés : le comparer à coutReelPostesBudgetes (coutReel compte aussi repas et frais fixes non budgétés). Montants avant taxes.",
    schema: { type: "object", properties: { projectId: S.id("Projet") }, required: ["projectId"] },
    appeler: async (a) => {
      const user = await exigerRole("ADMIN", "OFFICE");
      const projectId = str(a.projectId);
      await exigerProjetVisible(user, projectId);
      return (await lireBudgetProjet(projectId)) ?? { ok: false, error: "Projet introuvable." };
    },
  },
  {
    nom: "projets.suiviCouts",
    module: "projets",
    outil: "suivi_couts_projet",
    categorie: "lecture",
    description:
      "Suivi du coût d'un projet au fil des jours : heures pointées (× 65 $/h, taux de l'estimation, pour tout le monde ; la carte « Coûts réels » de la fiche compte plutôt le coût horaire de chaque employé, décision Q-1 en attente) et achats (dépenses, factures fournisseurs) cumulés jour par jour, contre le coût prévu (budget interne, sinon soumission sans repas ni frais fixes) et le prix de vente ; coutReelCompare = coût réel à postes égaux avec le coût prévu (budget interne partiel : postes budgétés seulement), base du % dépensé et des alertes ; % du coût prévu dépensé vs avancée des travaux (avancée des tâches seulement pour la projection), alerte si ça coûte plus vite que ça avance, coût final probable et marge probable. Montants avant taxes.",
    schema: { type: "object", properties: { projectId: S.id("Projet") }, required: ["projectId"] },
    appeler: async (a) => {
      const user = await exigerRole("ADMIN", "OFFICE");
      const projectId = str(a.projectId);
      await exigerProjetVisible(user, projectId);
      const s = await suiviCoutsProjet(projectId);
      if (!s) return { ok: false, error: "Projet introuvable." };
      const { points: _p, ...reste } = s;
      return reste;
    },
  },
  // ── Lectures ────────────────────────────────────────────────────────────────────────────────
  {
    nom: "projets.journal",
    module: "projets",
    categorie: "lecture",
    description: "Journal de chantier (entrées récentes) et fil d'activités d'un projet (30 derniers de chaque).",
    schema: { type: "object", properties: { projectId: S.id("Projet") }, required: ["projectId"] },
    appeler: async (a) => {
      const user = await exigerRole(...rolesPour("projets", "lire"));
      const projectId = str(a.projectId);
      await exigerProjetVisible(user, projectId);
      const { db } = await prismaOrg();
      const [logs, activites] = await Promise.all([
        db.dailyLog.findMany({
          where: { projectId },
          orderBy: { date: "desc" },
          take: 30,
          select: { id: true, date: true, meteo: true, equipePresente: true, travauxRealises: true, heures: true, author: { select: { name: true } } },
        }),
        db.activity.findMany({
          where: { projectId },
          orderBy: { createdAt: "desc" },
          take: 30,
          select: { id: true, type: true, contenu: true, createdAt: true, user: { select: { name: true } } },
        }),
      ]);
      return {
        journal: logs.map((l) => ({ ...l, heures: l.heures == null ? null : Number(l.heures), author: l.author?.name ?? null })),
        activites: activites.map((x) => ({ ...x, contenu: x.contenu.slice(0, 1000), user: x.user?.name ?? null })),
      };
    },
  },
  {
    nom: "projets.sousTraitantsProjet",
    module: "projets",
    categorie: "lecture",
    description:
      "Sous-traitants d'un projet : attributions (accès au portail), tâches confiées, déclarations d'avancement en attente et signalements ouverts (avec leurs messages).",
    schema: { type: "object", properties: { projectId: S.id("Projet") }, required: ["projectId"] },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const projectId = str(a.projectId);
      const { db } = await prismaOrg();
      const [attributions, taches, declarations, signalements] = await Promise.all([
        db.attributionSousTraitant.findMany({
          where: { projectId },
          orderBy: { createdAt: "desc" },
          take: 50,
          select: { id: true, debutAcces: true, finAcces: true, retireLe: true, sousTraitant: { select: { id: true, nom: true, specialite: true } } },
        }),
        db.scheduleTask.findMany({ where: { projectId, sousTraitantId: { not: null } }, take: 50, select: { id: true, nom: true, sousTraitantId: true, progression: true } }),
        db.declarationAvancement.findMany({
          where: { scheduleTask: { projectId }, statut: "EN_ATTENTE" },
          orderBy: { createdAt: "desc" },
          take: 50,
          select: { id: true, progression: true, terminee: true, note: true, createdAt: true, scheduleTask: { select: { id: true, nom: true, progression: true } }, sousTraitant: { select: { nom: true } } },
        }),
        db.signalementChantier.findMany({
          where: { projectId, statut: { not: "RESOLU" } },
          orderBy: { createdAt: "desc" },
          take: 30,
          select: {
            id: true,
            titre: true,
            statut: true,
            createdAt: true,
            sousTraitant: { select: { nom: true } },
            messages: { orderBy: { createdAt: "asc" }, take: 20, select: { deOperatrice: true, texte: true, createdAt: true } },
          },
        }),
      ]);
      return {
        attributions: attributions.map((x) => ({ ...x, actif: !x.retireLe && (!x.finAcces || x.finAcces > new Date()) })),
        tachesConfiees: taches,
        declarationsEnAttente: declarations,
        signalementsOuverts: signalements.map((s) => ({ ...s, messages: s.messages.map((m) => ({ ...m, texte: m.texte.slice(0, 1000) })) })),
      };
    },
  },
];
