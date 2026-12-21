/**
 * Pont MCP — module Tâches (app/(app)/taches/actions.ts, app/(app)/dashboard/a-faire-actions.ts).
 * Voir modules/leads.ts pour le modèle.
 *  - updateTodo remplace titre, échéance et priorité (description et personnes seulement si fournies) : on relit la
 *    tâche et on fusionne, pour qu'une modification partielle n'efface pas l'échéance.
 *  - lectures : tâches (filtres statut / responsable / projet / client / lead) et rappels.
 */
import { retirerAFaire, remettreAFaire } from "@/app/(app)/dashboard/a-faire-actions";
import { createReminder, createTodo, deleteReminder, deleteTodo, setTodoStatus, updateTodo } from "@/app/(app)/taches/actions";
import { prismaOrg } from "@/lib/organisation/db";
import type { Prisma, TodoStatus } from "@prisma/client";
import { S, booleen, exigerRole, fd, liste, nombre, str, strOu, type ActionMcp } from "../types";

const STATUTS = ["A_FAIRE", "EN_COURS", "FAIT"] as const;
const PRIORITES = ["BASSE", "NORMALE", "HAUTE"] as const;

export const ACTIONS_TACHES: ActionMcp[] = [
  {
    nom: "taches.createTodo",
    module: "taches",
    outil: "tache_creer",
    categorie: "interne",
    description:
      "Crée une tâche (à faire) : titre, description, échéance, priorité, personnes assignées (tâche partagée : la 1re = responsable ; aucune = l'acteur), reliée au besoin à un client, un lead ou un projet ; renvoie son id. Une tâche de lead dont le titre commence par un pictogramme de suivi (📞, 📲, ✍️…) remplace les autres tâches de suivi automatiques ouvertes du lead (une seule par lead) ; les tâches sans pictogramme ne touchent à rien. N'envoie rien.",
    schema: {
      type: "object",
      properties: {
        titre: S.texte("Titre (200 caractères max)"),
        description: S.texte("Description"),
        echeance: S.date("Échéance AAAA-MM-JJ (ou date et heure ISO)"),
        priorite: S.choix(PRIORITES, "Priorité (défaut NORMALE)"),
        assignes: S.liste("Ids des membres assignés (le premier = responsable principal)"),
        clientId: S.id("Client relié"),
        leadId: S.id("Lead relié"),
        projectId: S.id("Projet relié"),
      },
      required: ["titre"],
    },
    appeler: (a) =>
      createTodo(
        fd({
          titre: str(a.titre),
          description: str(a.description),
          echeance: str(a.echeance),
          priorite: str(a.priorite) || "NORMALE",
          assignedToId: liste(a.assignes),
          clientId: str(a.clientId),
          leadId: str(a.leadId),
          projectId: str(a.projectId),
        }),
      ),
  },
  {
    nom: "taches.updateTodo",
    module: "taches",
    categorie: "interne",
    description:
      "Modifie une tâche : seuls les champs fournis changent (titre, échéance et priorité sont relus et gardés sinon). echeance vide (\"\") = retirer l'échéance. `assignes`, s'il est fourni, remplace les personnes assignées.",
    schema: {
      type: "object",
      properties: {
        id: S.id("Tâche"),
        titre: S.texte("Titre"),
        description: S.texte("Description"),
        echeance: S.date("Échéance AAAA-MM-JJ ; \"\" = aucune"),
        priorite: S.choix(PRIORITES, "Priorité"),
        assignes: S.liste("Ids des membres assignés (REMPLACE la liste ; le premier = responsable)"),
      },
      required: ["id"],
    },
    appeler: async (a) => {
      const id = str(a.id);
      const t = await (await prismaOrg()).db.todo.findUnique({ where: { id }, select: { titre: true, echeance: true, priorite: true } });
      if (!t) return { ok: false, error: "Tâche introuvable." };
      const assignes = a.assignes !== undefined ? liste(a.assignes) : null;
      return updateTodo(
        id,
        fd({
          titre: a.titre !== undefined ? str(a.titre) : t.titre,
          echeance: a.echeance !== undefined ? str(a.echeance) : t.echeance ? t.echeance.toISOString() : "",
          priorite: str(a.priorite) || t.priorite,
          description: a.description !== undefined ? str(a.description) : undefined,
          assignesPresents: assignes ? "1" : undefined,
          assignedToId: assignes ?? undefined,
        }),
      );
    },
  },
  {
    nom: "taches.setTodoStatus",
    module: "taches",
    outil: "tache_statut",
    categorie: "interne",
    description: "Change le statut d'une tâche : A_FAIRE, EN_COURS ou FAIT (tâche partagée : faite pour toutes les personnes assignées). Tâche de lead cochée et plus rien de prévu pour ce lead : la réponse contient leadSansSuite {id, titre} : proposer la suite (leads.setLeadSuivi, leads.demarrerSuiviLead, étape Plus tard ou Perdu).",
    schema: { type: "object", properties: { id: S.id("Tâche"), statut: S.choix(STATUTS, "Nouveau statut") }, required: ["id", "statut"] },
    appeler: (a) => setTodoStatus(str(a.id), str(a.statut) as TodoStatus),
  },
  {
    nom: "taches.deleteTodo",
    module: "taches",
    categorie: "suppression",
    description: "Supprime DÉFINITIVEMENT une tâche (et ses rappels). Pour simplement la fermer : taches.setTodoStatus FAIT.",
    schema: { type: "object", properties: { id: S.id("Tâche") }, required: ["id"] },
    appeler: (a) => deleteTodo(str(a.id)),
  },
  {
    nom: "taches.createReminder",
    module: "taches",
    categorie: "interne",
    description: "Crée un rappel interne (dans le CRM, à l'équipe) à une date, avec un message, relié au besoin à une tâche, un projet, un lead ou un devis ; renvoie son id. Rien n'est envoyé au client.",
    schema: {
      type: "object",
      properties: {
        rappelAt: S.dateHeure("Date et heure du rappel"),
        message: S.texte("Message"),
        todoId: S.id("Tâche reliée"),
        projectId: S.id("Projet relié"),
        leadId: S.id("Lead relié"),
        quoteId: S.id("Devis relié"),
      },
      required: ["rappelAt"],
    },
    appeler: (a) =>
      createReminder(fd({ rappelAt: str(a.rappelAt), message: str(a.message), todoId: strOu(a.todoId), projectId: strOu(a.projectId), leadId: strOu(a.leadId), quoteId: strOu(a.quoteId) })),
  },
  {
    nom: "taches.deleteReminder",
    module: "taches",
    categorie: "suppression",
    description: "Supprime définitivement un rappel (id de taches.rappels).",
    schema: { type: "object", properties: { id: S.id("Rappel") }, required: ["id"] },
    appeler: (a) => deleteReminder(str(a.id)),
  },
  {
    nom: "taches.retirerAFaire",
    module: "taches",
    categorie: "interne",
    description:
      "Retire un élément calculé de la carte « À faire » du tableau de bord de l'utilisateur courant (clé `cle` d'un élément de dashboard_todo, ex. « rappeler:<id>:<date> »). Ne touche à aucune donnée (lead, devis…) : seulement la liste des éléments masqués.",
    schema: { type: "object", properties: { cle: S.texte("Clé de l'élément (actions[].cle de dashboard_todo)") }, required: ["cle"] },
    appeler: (a) => retirerAFaire(str(a.cle)),
  },
  {
    nom: "taches.remettreAFaire",
    module: "taches",
    categorie: "interne",
    description: "Remet dans la carte « À faire » un élément qui avait été retiré (même clé).",
    schema: { type: "object", properties: { cle: S.texte("Clé de l'élément") }, required: ["cle"] },
    appeler: (a) => remettreAFaire(str(a.cle)),
  },

  // ── Lectures ──────────────────────────────────────────────────────────────
  {
    nom: "taches.lister",
    module: "taches",
    categorie: "lecture",
    description:
      "Tâches (à faire) avec filtres : statut (défaut : non faites), responsable / personne assignée, projet, client, lead, en retard seulement. Chaque tâche : titre, description courte, échéance, priorité, statut, personnes assignées, fiche reliée. Échéances les plus proches d'abord.",
    schema: {
      type: "object",
      properties: {
        statut: S.choix([...STATUTS, "OUVERTES", "TOUTES"], "Statut (défaut OUVERTES = A_FAIRE + EN_COURS)"),
        responsableId: S.id("Membre assigné (responsable ou personne cochée)"),
        projectId: S.id("Projet"),
        clientId: S.id("Client"),
        leadId: S.id("Lead"),
        enRetard: S.bool("Seulement les tâches dont l'échéance est passée"),
        recherche: S.texte("Mot dans le titre"),
        limite: S.nombre("Nombre max (défaut 30, max 50)"),
      },
    },
    appeler: async (a) => {
      await exigerRole("SUPERADMIN", "ADMIN", "OFFICE");
      const statut = str(a.statut) || "OUVERTES";
      const where: Prisma.TodoWhereInput = {};
      if (statut === "OUVERTES") where.statut = { not: "FAIT" };
      else if (statut !== "TOUTES") where.statut = statut as TodoStatus;
      const resp = strOu(a.responsableId);
      if (resp) where.OR = [{ assignedToId: resp }, { assignations: { some: { userId: resp } } }];
      if (strOu(a.projectId)) where.projectId = str(a.projectId);
      if (strOu(a.clientId)) where.clientId = str(a.clientId);
      if (strOu(a.leadId)) where.leadId = str(a.leadId);
      if (booleen(a.enRetard)) where.echeance = { lt: new Date() };
      if (strOu(a.recherche)) where.titre = { contains: str(a.recherche), mode: "insensitive" };
      const taches = await (await prismaOrg()).db.todo.findMany({
        where,
        orderBy: [{ echeance: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }],
        take: Math.min(50, Math.max(1, nombre(a.limite) ?? 30)),
        select: {
          id: true, titre: true, description: true, echeance: true, priorite: true, statut: true, createdAt: true,
          assignedTo: { select: { id: true, name: true } },
          assignations: { select: { user: { select: { id: true, name: true } } } },
          client: { select: { id: true, name: true } },
          lead: { select: { id: true, title: true } },
          project: { select: { id: true, name: true } },
        },
      });
      return taches.map((t) => ({
        id: t.id,
        titre: t.titre,
        description: t.description?.slice(0, 300) ?? null,
        echeance: t.echeance,
        priorite: t.priorite,
        statut: t.statut,
        creeLe: t.createdAt,
        responsable: t.assignedTo,
        assignes: t.assignations.map((x) => x.user),
        client: t.client,
        lead: t.lead,
        projet: t.project,
      }));
    },
  },
  {
    nom: "taches.rappels",
    module: "taches",
    categorie: "lecture",
    description: "Rappels internes (Planification → Tâches) : date, message, déjà signalé ou non, fiche reliée (tâche, projet, lead, devis). Par défaut ceux à venir et ceux de la dernière semaine.",
    schema: {
      type: "object",
      properties: {
        tous: S.bool("Inclure aussi les anciens rappels"),
        leadId: S.id("Lead"),
        projectId: S.id("Projet"),
        limite: S.nombre("Nombre max (défaut 30, max 50)"),
      },
    },
    appeler: async (a) => {
      await exigerRole("SUPERADMIN", "ADMIN", "OFFICE");
      const where: Prisma.ReminderWhereInput = {};
      if (!booleen(a.tous)) where.rappelAt = { gte: new Date(Date.now() - 7 * 86_400_000) };
      if (strOu(a.leadId)) where.leadId = str(a.leadId);
      if (strOu(a.projectId)) where.projectId = str(a.projectId);
      const rappels = await (await prismaOrg()).db.reminder.findMany({
        where,
        orderBy: { rappelAt: "asc" },
        take: Math.min(50, Math.max(1, nombre(a.limite) ?? 30)),
        select: {
          id: true, rappelAt: true, message: true, envoye: true, canal: true,
          todo: { select: { id: true, titre: true } },
          project: { select: { id: true, name: true } },
          lead: { select: { id: true, title: true } },
          quote: { select: { id: true, numero: true } },
        },
      });
      return rappels;
    },
  },
];
