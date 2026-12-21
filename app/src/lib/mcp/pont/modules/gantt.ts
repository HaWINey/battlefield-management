/**
 * Pont MCP — module gantt (plan 18). Voir modules/leads.ts pour le modèle.
 * Source : lib/actions/schedule.ts. updateTask est un formulaire complet → on relit la tâche et on fusionne.
 * Les changements de dates propagent les dépendances (cascade) comme dans l'interface.
 * Chemin critique, surcharges et prédécesseurs : calculés par getProjectSchedule (comme l'écran), joints par lib/mcp/gantt-resume.
 * Les créations renvoient l'id créé (`id`).
 */
import {
  addDependency,
  assignResource,
  createResource,
  createTask,
  deleteTask,
  removeDependency,
  setTaskProgress,
  unassignResource,
  updateTask,
  updateTaskDates,
  updateTaskDetails,
} from "@/lib/actions/schedule";
import { fusionnerBarre, joindrePlanning, cheminCritique, toucheFormulaire } from "@/lib/mcp/gantt-resume";
import { getProjectSchedule } from "@/lib/schedule-data";
import { conflitsRessources } from "@/lib/planification/conflits";
import { jourDemande, lireTableauJour } from "@/lib/planification/jour";
import { prismaOrg } from "@/lib/organisation/db";
import { exigerProjetVisible, exigerTacheVisible } from "@/lib/securite/acces-projet";
import { rolesPour } from "@/lib/securite/permissions";
import type { DependencyType } from "@prisma/client";
import { S, booleen, exigerRole, fd, nombre, str, type ActionMcp } from "../types";

const TYPES_DEP = ["FS", "SS", "FF", "SF"] as const;

const CHAMPS_TACHE = {
  nom: S.texte("Nom de la tâche"),
  dateDebut: S.date("Début"),
  dureeJours: S.nombre("Durée en jours ouvrables (défaut 1 ; 0 pour un jalon)"),
  isMilestone: S.bool("Jalon (durée 0)"),
  couleur: S.texte("Couleur (ex. #2563eb)"),
  assignedToUserId: S.id("Utilisateur assigné"),
};

/** Détails hors formulaire du Gantt (action schedule.updateTaskDetails). */
const CHAMPS_DETAILS = {
  visibleClient: S.bool("Visible par le client (courriel de confirmation, portail)"),
  libelleClient: { type: ["string", "null"], description: "Libellé montré au client (null = le nom de la tâche)" },
  heuresPrevues: { type: ["number", "null"], description: "Heures-personnes prévues (null = aucune)" },
};
const CLES_DETAILS = Object.keys(CHAMPS_DETAILS) as (keyof typeof CHAMPS_DETAILS)[];

function details(a: Record<string, unknown>) {
  const d: { visibleClient?: boolean; libelleClient?: string | null; heuresPrevues?: number | null } = {};
  if (a.visibleClient !== undefined) d.visibleClient = booleen(a.visibleClient);
  if (a.libelleClient !== undefined) d.libelleClient = a.libelleClient === null ? null : str(a.libelleClient) || null;
  if (a.heuresPrevues !== undefined) d.heuresPrevues = a.heuresPrevues === null || a.heuresPrevues === "" ? null : nombre(a.heuresPrevues) ?? NaN;
  return d;
}
const toucheDetails = (a: Record<string, unknown>) => CLES_DETAILS.some((k) => a[k] !== undefined);

const jour = (v: unknown): string => (v instanceof Date ? v.toISOString().slice(0, 10) : str(v));

function formulaireTache(v: Record<string, unknown>, extra: Record<string, unknown> = {}): FormData {
  return fd({
    ...extra,
    nom: str(v.nom),
    dateDebut: jour(v.dateDebut),
    dureeJours: v.dureeJours == null ? "1" : String(v.dureeJours),
    isMilestone: booleen(v.isMilestone),
    couleur: str(v.couleur),
    assignedToUserId: str(v.assignedToUserId),
  });
}

export const ACTIONS_GANTT: ActionMcp[] = [
  {
    nom: "schedule.createTask",
    outil: "gantt_creer_tache",
    module: "gantt",
    categorie: "interne",
    description: "Crée une barre (ou un jalon) dans le Gantt d'un projet et renvoie son id ; la fin est calculée en jours ouvrables. N'avise personne.",
    schema: { type: "object", properties: { projectId: S.id("Projet"), ...CHAMPS_TACHE, parentTaskId: S.id("Tâche parente (sous-tâche)") }, required: ["projectId", "nom", "dateDebut"] },
    appeler: (a) => createTask(formulaireTache(a, { projectId: str(a.projectId), parentTaskId: str(a.parentTaskId) })),
  },
  {
    nom: "schedule.updateTask",
    outil: "gantt_modifier_tache",
    module: "gantt",
    categorie: "interne",
    description:
      "Modifie une barre du Gantt en un appel, seuls les champs fournis changent : durée seule = {id, dureeJours} (début gardé, fin recalculée en jours ouvrables, successeurs décalés) ; aussi nom, début, jalon, couleur, assigné, visibleClient, libelleClient, heuresPrevues.",
    schema: { type: "object", properties: { id: S.id("Tâche du Gantt (barre)"), ...CHAMPS_TACHE, ...CHAMPS_DETAILS }, required: ["id"] },
    appeler: async (a) => {
      const id = str(a.id);
      const formulaire = toucheFormulaire(a);
      const autres = toucheDetails(a);
      if (!formulaire && !autres) return { ok: false, error: "Aucun champ à modifier." };
      if (formulaire) {
        const { db } = await prismaOrg();
        const t = await db.scheduleTask.findUnique({ where: { id }, select: { nom: true, dateDebut: true, dureeJours: true, isMilestone: true, couleur: true, assignedToUserId: true } });
        if (!t) return { ok: false, error: "Tâche introuvable." };
        const r = await updateTask(id, formulaireTache(fusionnerBarre(t, a)));
        if (!r.ok || !autres) return r.ok ? { ...r, id } : r;
      }
      return updateTaskDetails(id, details(a));
    },
  },
  {
    nom: "schedule.updateTaskDetails",
    outil: "gantt_details_tache",
    module: "gantt",
    categorie: "interne",
    description:
      "Détails d'une barre hors formulaire du Gantt : visible par le client, libellé client, heures prévues (libellé ou heures = modifiée à la main, gardée à la régénération du plan). Sous-traitant : portail.confierTaches.",
    schema: { type: "object", properties: { id: S.id("Tâche du Gantt (barre)"), ...CHAMPS_DETAILS }, required: ["id"] },
    appeler: (a) => updateTaskDetails(str(a.id), details(a)),
  },
  {
    nom: "schedule.updateTaskDates",
    module: "gantt",
    outil: "gantt_deplacer_tache",
    categorie: "interne",
    description: "Déplace / redimensionne une tâche du Gantt (début et fin) ; les tâches dépendantes sont décalées en cascade.",
    schema: { type: "object", properties: { id: S.id("Tâche du Gantt"), dateDebut: S.date("Nouveau début"), dateFin: S.date("Nouvelle fin") }, required: ["id", "dateDebut", "dateFin"] },
    appeler: (a) => updateTaskDates(str(a.id), str(a.dateDebut), str(a.dateFin)),
  },
  {
    nom: "schedule.setTaskProgress",
    module: "gantt",
    outil: "gantt_avancement",
    categorie: "interne",
    description: "Fixe l'avancement (0-100 %) d'une tâche du Gantt.",
    schema: { type: "object", properties: { id: S.id("Tâche du Gantt"), progression: S.nombre("Avancement en %, 0 à 100") }, required: ["id", "progression"] },
    appeler: (a) => setTaskProgress(str(a.id), nombre(a.progression) ?? 0),
  },
  {
    nom: "schedule.deleteTask",
    module: "gantt",
    categorie: "suppression",
    description: "Supprime définitivement une tâche du Gantt (ses dépendances, affectations et sous-tâches partent avec).",
    schema: { type: "object", properties: { id: S.id("Tâche du Gantt") }, required: ["id"] },
    appeler: (a) => deleteTask(str(a.id)),
  },
  {
    nom: "schedule.addDependency",
    outil: "gantt_lier_taches",
    module: "gantt",
    categorie: "interne",
    description: "Ajoute une dépendance entre deux tâches (FS fin→début par défaut, SS, FF, SF ; décalage en jours ouvrables) et décale le successeur au besoin ; renvoie l'id de la dépendance. Refuse les boucles (A attend B et B attendrait A, directement ou par une chaîne) et deux tâches de projets différents.",
    schema: {
      type: "object",
      properties: {
        predecessorId: S.id("Tâche prédécesseur"),
        successorId: S.id("Tâche successeur"),
        type: S.choix(TYPES_DEP, "Type de lien (défaut FS)"),
        lagJours: S.nombre("Décalage en jours ouvrables (défaut 0)"),
      },
      required: ["predecessorId", "successorId"],
    },
    appeler: (a) => addDependency(str(a.predecessorId), str(a.successorId), (str(a.type) || "FS") as DependencyType, nombre(a.lagJours) ?? 0),
  },
  {
    nom: "schedule.removeDependency",
    module: "gantt",
    categorie: "interne",
    description: "Retire une dépendance entre deux tâches (les dates ne bougent pas ; se recrée par schedule.addDependency).",
    schema: { type: "object", properties: { id: S.id("Dépendance (voir gantt.taches)") }, required: ["id"] },
    appeler: (a) => removeDependency(str(a.id)),
  },
  {
    nom: "schedule.assignResource",
    outil: "gantt_affecter_ressource",
    module: "gantt",
    categorie: "interne",
    description: "Affecte une ressource (employé, équipe, équipement) à une barre du Gantt ; renvoie l'id de l'affectation.",
    schema: { type: "object", properties: { taskId: S.id("Tâche du Gantt"), resourceId: S.id("Ressource (voir gantt.ressources)") }, required: ["taskId", "resourceId"] },
    appeler: (a) => assignResource(str(a.taskId), str(a.resourceId)),
  },
  {
    nom: "schedule.unassignResource",
    module: "gantt",
    categorie: "interne",
    description: "Retire une affectation de ressource d'une tâche (se refait par schedule.assignResource).",
    schema: { type: "object", properties: { assignmentId: S.id("Affectation (voir gantt.taches)") }, required: ["assignmentId"] },
    appeler: (a) => unassignResource(str(a.assignmentId)),
  },
  {
    nom: "schedule.createResource",
    module: "gantt",
    categorie: "interne",
    description: "Crée une ressource de planification (EQUIPE, EQUIPEMENT ou EMPLOYE) et renvoie son id. Pour un employé avec coût horaire / NIP, préférer timeclock.saveEmployee.",
    schema: { type: "object", properties: { nom: S.texte("Nom"), type: S.choix(["EQUIPE", "EQUIPEMENT", "EMPLOYE"], "Type (défaut EQUIPE)") }, required: ["nom"] },
    appeler: (a) => createResource(fd({ nom: str(a.nom), type: str(a.type) || "EQUIPE" })),
  },
  // ── Lectures ────────────────────────────────────────────────────────────────────────────────
  {
    nom: "gantt.taches",
    module: "gantt",
    outil: "gantt_taches",
    categorie: "lecture",
    description:
      "Gantt d'un projet au complet (barres, dépendances, chemin critique, surcharges, à-faire). `aFaire` = les tâches à faire du projet (liste des tâches) : celles qui ont une échéance paraissent sous les barres du Gantt, à leur date ; pour en placer ou en déplacer une, tache_creer (avec projectId et echeance) ou taches.updateTodo (echeance AAAA-MM-JJ), tache_statut pour la cocher ; `sansEcheance` = celles qui n'y paraissent pas encore. `taches` = les barres du Gantt (gantt_deplacer_tache, gantt_avancement, schedule.createTask) : dates, durée, avancement, jalon, assigné, sous-traitant, origine (générée par le plan ou manuelle), modifieManuellement, sourceRef, visibleClient, `critique` (sur le chemin critique), `predecesseurs` (id de la dépendance, predecessorId, predecessorNom, type, décalage), `successeurs` (id, successorId, successeurNom, type, décalage) et ressources affectées (id d'affectation). `cheminCritique` = barres critiques dans l'ordre ; `surcharges` = une ressource affectée à deux barres qui se chevauchent, y compris une barre d'un AUTRE projet (« (projet X) ») ou un congé de la personne (« (indisponible) »). Une seule barre : gantt.tache.",
    schema: { type: "object", properties: { projectId: S.id("Projet") }, required: ["projectId"] },
    appeler: async (a) => {
      const user = await exigerRole(...rolesPour("projets", "lire"));
      const projectId = str(a.projectId);
      await exigerProjetVisible(user, projectId);
      const { db } = await prismaOrg();
      const planning = await getProjectSchedule(projectId);
      const taches = await db.scheduleTask.findMany({
        where: { projectId },
        orderBy: [{ ordre: "asc" }, { dateDebut: "asc" }],
        take: 200,
        select: {
          id: true,
          nom: true,
          dateDebut: true,
          dateFin: true,
          dureeJours: true,
          progression: true,
          isMilestone: true,
          parentTaskId: true,
          couleur: true,
          heuresPrevues: true,
          workTaskCode: true,
          termineeLe: true,
          origine: true,
          modifieManuellement: true,
          sourceRef: true,
          visibleClient: true,
          assignedToUser: { select: { id: true, name: true } },
          sousTraitant: { select: { id: true, nom: true } },
          dependenciesOut: { select: { id: true, successorId: true, type: true, lagJours: true } },
          assignments: { select: { id: true, resource: { select: { id: true, nom: true, type: true } } } },
        },
      });
      const todos = await db.todo.findMany({
        where: { projectId },
        orderBy: [{ echeance: "asc" }, { createdAt: "asc" }],
        take: 200,
        select: { id: true, titre: true, echeance: true, statut: true, priorite: true, assignedTo: { select: { id: true, name: true } } },
      });
      const { jourEcheance } = await import("@/lib/jour-echeance");
      const aFaire = todos.map((t) => ({ id: t.id, titre: t.titre, echeance: t.echeance ? jourEcheance(t.echeance) : null, statut: t.statut, priorite: t.priorite, assigne: t.assignedTo }));
      const barres = taches.map(({ dependenciesOut, assignments, ...t }) => ({
        ...t,
        heuresPrevues: t.heuresPrevues == null ? null : Number(t.heuresPrevues),
        successeurs: dependenciesOut,
        ressources: assignments.map((x) => ({ affectationId: x.id, ...x.resource })),
      }));
      return {
        taches: joindrePlanning(barres, planning),
        cheminCritique: cheminCritique(planning),
        surcharges: planning.overloads,
        aFaire: aFaire.filter((t) => t.echeance),
        sansEcheance: aFaire.filter((t) => !t.echeance),
      };
    },
  },
  {
    nom: "gantt.tache",
    outil: "gantt_tache",
    module: "gantt",
    categorie: "lecture",
    description:
      "Lit UNE barre du Gantt par son id : dates, durée, avancement, jalon, assigné, sous-traitant, heures et quantités prévues, visibleClient, libelleClient, origine, parent et sous-tâches, prédécesseurs et successeurs nommés, ressources, critique (chemin critique).",
    schema: { type: "object", properties: { id: S.id("Tâche du Gantt (barre)") }, required: ["id"] },
    appeler: async (a) => {
      const user = await exigerRole(...rolesPour("projets", "lire"));
      const id = str(a.id);
      await exigerTacheVisible(user, id);
      const { db } = await prismaOrg();
      const t = await db.scheduleTask.findUnique({
        where: { id },
        select: {
          id: true, projectId: true, nom: true, dateDebut: true, dateFin: true, dureeJours: true, progression: true, isMilestone: true, couleur: true, ordre: true,
          workTaskCode: true, unite: true, quantitePrevue: true, heuresPrevues: true, quantiteRealisee: true, facteursRencontres: true, termineeLe: true,
          origine: true, modifieManuellement: true, sourceRef: true, visibleClient: true, libelleClient: true, createdAt: true, updatedAt: true,
          project: { select: { id: true, name: true } },
          parent: { select: { id: true, nom: true } },
          children: { select: { id: true, nom: true }, take: 50 },
          assignedToUser: { select: { id: true, name: true } },
          sousTraitant: { select: { id: true, nom: true } },
          dependenciesOut: { select: { id: true, successorId: true, type: true, lagJours: true } },
          assignments: { select: { id: true, resource: { select: { id: true, nom: true, type: true } } } },
        },
      });
      if (!t) return { ok: false, error: "Tâche introuvable." };
      const planning = await getProjectSchedule(t.projectId);
      const { dependenciesOut, assignments, ...reste } = t;
      const n = (v: { toString(): string } | null) => (v == null ? null : Number(v));
      const [barre] = joindrePlanning(
        [{ ...reste, quantitePrevue: n(t.quantitePrevue), heuresPrevues: n(t.heuresPrevues), quantiteRealisee: n(t.quantiteRealisee), successeurs: dependenciesOut, ressources: assignments.map((x) => ({ affectationId: x.id, ...x.resource })) }],
        planning,
      );
      return barre;
    },
  },
  {
    nom: "gantt.ressources",
    module: "gantt",
    categorie: "lecture",
    description: "Ressources de planification actives (employés, équipes, équipements) pour affecter aux tâches.",
    schema: { type: "object", properties: { type: S.choix(["EQUIPE", "EQUIPEMENT", "EMPLOYE"], "Filtrer par type") } },
    appeler: async (a) => {
      await exigerRole(...rolesPour("projets", "lire"));
      const { db } = await prismaOrg();
      const type = str(a.type);
      return db.resource.findMany({
        where: { actif: true, ...(type ? { type: type as "EQUIPE" | "EQUIPEMENT" | "EMPLOYE" } : {}) },
        orderBy: { nom: "asc" },
        take: 50,
        select: { id: true, nom: true, type: true },
      });
    },
  },
  {
    nom: "planification.conflitsRessources",
    module: "gantt",
    categorie: "lecture",
    description:
      "Conflits de ressources de TOUTE l'entreprise sur une période (comme le bandeau de l'onglet « Charge de l'équipe ») : une personne, une équipe ou un équipement affecté au même moment à des tâches de deux projets différents (genre PROJETS), ou une personne qui a une tâche pendant un congé / une indisponibilité de l'agenda d'équipe (genre INDISPONIBLE). Signal seulement, rien n'est bloqué. Chaque conflit : ressource, jours communs (du, au), tâche et projet, autre tâche ou titre de l'indisponibilité. Défaut : les 14 prochains jours.",
    schema: {
      type: "object",
      properties: { debut: S.date("Premier jour (défaut aujourd'hui)"), fin: S.date("Dernier jour inclus (défaut aujourd'hui + 13 jours ; au plus 120 jours)") },
    },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const jourValide = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(str(v)) ? new Date(`${str(v)}T12:00:00.000Z`) : null);
      const debut = jourValide(a.debut) ?? new Date();
      const finVoulue = jourValide(a.fin) ?? new Date(debut.getTime() + 13 * 86_400_000);
      const fin = new Date(Math.min(finVoulue.getTime(), debut.getTime() + 120 * 86_400_000));
      if (fin < debut) return { ok: false, error: "La fin doit suivre le début." };
      const conflits = await conflitsRessources(debut, fin);
      return { nombre: conflits.length, conflits: conflits.slice(0, 200) };
    },
  },
  {
    nom: "planification.jour",
    module: "gantt",
    categorie: "lecture",
    description:
      "Tableau du jour (page /planification/jour) : pour UN jour (défaut demain, heure de Québec), chaque chantier (heure d'arrivée, adresse, tâches du Gantt actives) avec ses employés (assignés ou affectés aux barres ; `affectations` = id d'affectation retirable par schedule.unassignResource), ses machines (ressources EQUIPE / EQUIPEMENT du Gantt + besoins d'équipement du projet), ses camions (un camion SUIT son conducteur habituel de la flotte : déduit, aucune affectation de véhicule n'existe) et ses sous-traitants ; `disponibles` (employés, machines, camions affectés nulle part), `absents` (agenda d'équipe), `conflits` (PERSONNE ou MACHINE sur deux chantiers, CAMION dont le conducteur est sur deux chantiers, INDISPONIBLE = absent placé, HORS_SERVICE = camion hors service dont le conducteur travaille ; signal seulement), `horaires` = APERÇU du texte par employé (rien n'est envoyé : l'envoi reste programme_publier / programme_chantier), `pointage` = heures pointées ce jour-là par chantier et par personne (enCours = quart ouvert). Affecter : schedule.assignResource (taskId d'une tâche du chantier, resourceId). Aucun prix ni coût.",
    schema: { type: "object", properties: { jour: S.date("Jour AAAA-MM-JJ (défaut : demain, heure de Québec)") } },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      return lireTableauJour(jourDemande(str(a.jour)));
    },
  },
];
