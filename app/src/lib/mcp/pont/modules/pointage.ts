/**
 * Pont MCP — module pointage (plan 18). Voir modules/leads.ts pour le modèle.
 * Source : lib/actions/timeclock.ts (gestion du bureau). NON catalogués : clockIn / clockOut / startBreak / endBreak
 * (poinçon de l'acteur lui-même depuis son téléphone, avec GPS et photo : timeclock.createEntry couvre la saisie
 * déléguée) et kioskPunch (kiosque à NIP). Le NIP des employés n'est jamais saisi ni lu par le MCP.
 * Les heures sans fuseau seraient lues en UTC par le conteneur : les schémas exigent un décalage (-05:00 / -04:00).
 */
import {
  approveEntry,
  createEntry,
  deleteEmployee,
  deleteEntry,
  saveEmployee,
  setProjectGeofence,
  updateEntry,
} from "@/lib/actions/timeclock";
import { prismaOrg } from "@/lib/organisation/db";
import { S, booleen, exigerRole, nombre, str, strOu, type ActionMcp } from "../types";
import { bornesJoursQuebec } from "@/lib/timeclock";
import { NOTE_A_CONFIRMER, estAConfirmer } from "@/lib/timeclock/gestes";

const HEURE = (d: string) => S.texte(`${d} — ISO AVEC fuseau de Québec, ex. 2026-11-20T07:00:00-05:00`);

const dec = (v: unknown) => (v == null ? null : Number(v));

/** Bornes d'une période en jours de Québec AAAA-MM-JJ (heure normale ou avancée, lib/timeclock.ts#bornesJoursQuebec). */
function periode(a: Record<string, unknown>) {
  const b = bornesJoursQuebec(str(a.du), str(a.au));
  const debut = b.de ?? new Date(Date.now() - 14 * 86_400_000);
  const fin = b.a ? new Date(b.a.getTime() - 1) : new Date();
  return { debut, fin };
}

export const ACTIONS_POINTAGE: ActionMcp[] = [
  {
    nom: "timeclock.createEntry",
    module: "pointage",
    categorie: "interne",
    description: "Ajoute une entrée de pointage manuelle (déjà approuvée) pour un employé : entrée, sortie, projet / tâche, note.",
    schema: {
      type: "object",
      properties: {
        resourceId: S.id("Employé (voir equipe.employes)"),
        clockIn: HEURE("Entrée"),
        clockOut: HEURE("Sortie"),
        projectId: S.id("Projet"),
        taskId: S.id("Tâche du Gantt"),
        note: S.texte("Note"),
      },
      required: ["resourceId", "clockIn", "clockOut"],
    },
    appeler: (a) =>
      createEntry({ resourceId: str(a.resourceId), clockIn: str(a.clockIn), clockOut: str(a.clockOut), projectId: strOu(a.projectId) ?? null, taskId: strOu(a.taskId) ?? null, note: strOu(a.note) ?? null }),
  },
  {
    nom: "timeclock.updateEntry",
    module: "pointage",
    categorie: "interne",
    description: "Corrige une entrée de pointage : seuls les champs fournis changent (les autres sont relus et gardés) ; les heures travaillées sont recalculées (pauses déduites). Sert aussi à fermer un pointage oublié (pointage.oublies) en donnant clockOut. Si la main-d'œuvre de l'entrée est déjà au grand livre et que les heures, le projet ou le jour changent : l'écriture est contrepassée et la M.O. recomptabilisée (tout ou rien) ; refusé si la période comptable de l'écriture est fermée.",
    schema: {
      type: "object",
      properties: { id: S.id("Entrée de pointage"), clockIn: HEURE("Entrée"), clockOut: HEURE("Sortie"), projectId: S.id("Projet (vide = aucun)"), taskId: S.id("Tâche (vide = aucune)"), note: S.texte("Note") },
      required: ["id"],
    },
    appeler: async (a) => {
      const id = str(a.id);
      const { db } = await prismaOrg();
      const e = await db.timeClockEntry.findUnique({ where: { id }, select: { clockIn: true, clockOut: true, projectId: true, taskId: true, note: true } });
      if (!e) return { ok: false, error: "Entrée introuvable." };
      const clockOut = a.clockOut !== undefined ? str(a.clockOut) : e.clockOut?.toISOString() ?? "";
      if (!clockOut) return { ok: false, error: "Entrée encore ouverte : fournir clockOut." };
      return updateEntry(id, {
        clockIn: a.clockIn !== undefined ? str(a.clockIn) : e.clockIn.toISOString(),
        clockOut,
        projectId: a.projectId !== undefined ? strOu(a.projectId) ?? null : e.projectId,
        taskId: a.taskId !== undefined ? strOu(a.taskId) ?? null : e.taskId,
        note: a.note !== undefined ? strOu(a.note) ?? null : e.note,
      });
    },
  },
  {
    nom: "timeclock.deleteEntry",
    module: "pointage",
    categorie: "suppression",
    description: "Supprime définitivement une entrée de pointage (ses pauses partent avec). Main-d'œuvre déjà comptabilisée : contrepassée dans la même opération ; refusé si sa période comptable est fermée.",
    schema: { type: "object", properties: { id: S.id("Entrée de pointage") }, required: ["id"] },
    appeler: (a) => deleteEntry(str(a.id)),
  },
  {
    nom: "timeclock.approveEntry",
    module: "pointage",
    categorie: "interne",
    description: "Approuve une entrée de pointage (ou retire l'approbation avec approved = false). Retirer l'approbation contrepasse la main-d'œuvre déjà comptabilisée (refusé si sa période est fermée) ; approuver ne comptabilise rien (comptabilite.recurrents.postLaborPeriode).",
    schema: { type: "object", properties: { id: S.id("Entrée de pointage"), approved: S.bool("Approuvée (défaut true)") }, required: ["id"] },
    appeler: (a) => approveEntry(str(a.id), a.approved === undefined ? true : booleen(a.approved)),
  },
  {
    nom: "timeclock.setProjectGeofence",
    module: "pointage",
    categorie: "interne",
    description: "Définit le géorepérage du chantier (coordonnées + rayon en mètres) qui contrôle les poinçons mobiles, ou le retire (lat/lng vides).",
    schema: { type: "object", properties: { projectId: S.id("Projet"), lat: S.nombre("Latitude"), lng: S.nombre("Longitude"), rayonM: S.nombre("Rayon en mètres (défaut 150)") }, required: ["projectId"] },
    appeler: (a) => {
      const lat = nombre(a.lat) ?? null;
      const lng = nombre(a.lng) ?? null;
      return setProjectGeofence(str(a.projectId), lat, lng, lat != null && lng != null ? nombre(a.rayonM) ?? 150 : null);
    },
  },
  {
    nom: "timeclock.saveEmployee",
    module: "pointage",
    categorie: "interne",
    description:
      "Crée (sans id) ou modifie un employé du registre de pointage : nom, coût horaire, compte CRM lié, actif. En modification, seuls les champs fournis changent. Le NIP du kiosque ne se règle pas ici (interface seulement).",
    schema: {
      type: "object",
      properties: {
        id: S.id("Employé à modifier (vide = nouvel employé)"),
        nom: S.texte("Nom"),
        coutHoraire: S.nombre("Coût horaire ($/h)"),
        userId: S.id("Compte CRM lié (vide = aucun)"),
        actif: S.bool("Actif"),
        telephone: S.texte("Cellulaire (textos du programme de chantier ; vide = retirer)"),
      },
    },
    appeler: async (a) => {
      const id = strOu(a.id) ?? null;
      let base = { nom: "", coutHoraire: null as string | null, userId: null as string | null, actif: true };
      if (id) {
        const { db } = await prismaOrg();
        const r = await db.resource.findUnique({ where: { id }, select: { nom: true, coutHoraire: true, userId: true, actif: true, type: true } });
        if (!r || r.type !== "EMPLOYE") return { ok: false, error: "Employé introuvable." };
        base = { nom: r.nom, coutHoraire: r.coutHoraire == null ? null : String(r.coutHoraire), userId: r.userId, actif: r.actif };
      }
      return saveEmployee(id, {
        nom: a.nom !== undefined ? str(a.nom) : base.nom,
        coutHoraire: a.coutHoraire !== undefined ? (a.coutHoraire == null || a.coutHoraire === "" ? null : String(a.coutHoraire)) : base.coutHoraire,
        userId: a.userId !== undefined ? strOu(a.userId) ?? null : base.userId,
        actif: a.actif !== undefined ? booleen(a.actif) : base.actif,
        ...(a.telephone !== undefined ? { telephone: str(a.telephone) } : {}),
      });
    },
  },
  {
    nom: "timeclock.deleteEmployee",
    module: "pointage",
    categorie: "suppression",
    description: "Supprime DÉFINITIVEMENT un employé du registre : TOUTES ses entrées de pointage et affectations partent avec. Refusé si un de ses pointages a sa main-d'œuvre comptabilisée au grand livre : le désactiver à la place. Préférer actif = false (timeclock.saveEmployee).",
    schema: { type: "object", properties: { id: S.id("Employé") }, required: ["id"] },
    appeler: (a) => deleteEmployee(str(a.id)),
  },
  // ── Lectures ────────────────────────────────────────────────────────────────────────────────
  {
    nom: "pointage.oublies",
    module: "pointage",
    categorie: "lecture",
    description:
      "Pointages oubliés : entrées encore ouvertes depuis plus de 16 h (le poinçon de l'employé est refusé tant que le bureau n'a pas inscrit l'heure de fin avec timeclock.updateEntry). Rien n'est fermé d'office.",
    schema: { type: "object", properties: {} },
    appeler: async () => {
      await exigerRole("ADMIN", "OFFICE");
      const { db } = await prismaOrg();
      const limite = new Date(Date.now() - 16 * 3_600_000); // même seuil que lib/actions/timeclock.ts (QUART_OUBLIE_MS)
      const rows = await db.timeClockEntry.findMany({
        where: { clockOut: null, clockIn: { lt: limite } },
        orderBy: { clockIn: "asc" },
        take: 50,
        select: { id: true, clockIn: true, method: true, resource: { select: { id: true, nom: true } }, project: { select: { id: true, name: true } } },
      });
      return {
        nombre: rows.length,
        entrees: rows.map((r) => ({ ...r, ouverteDepuisHeures: Math.round((Date.now() - r.clockIn.getTime()) / 360_000) / 10 })),
      };
    },
  },
  {
    nom: "pointage.entrees",
    module: "pointage",
    outil: "pointage_entrees",
    categorie: "lecture",
    description:
      "Entrées de pointage d'une période (défaut : 14 derniers jours), filtrables par employé et projet : entrée, sortie, heures, projet, tâche, méthode, géorepérage, approbation, total des heures. Pointage fait sans réseau (L5-04) : horsLigne = vrai, heures brutes du téléphone (clockInAppareil / clockOutAppareil) ; aConfirmer = vrai si l'heure est douteuse (reçu plus de 48 h après, heure du téléphone incohérente ; un quart de plus de 16 h est refusé comme pointage oublié, voir pointage.oublies) : le bureau vérifie puis approuve (timeclock.approveEntry) ou corrige (timeclock.updateEntry).",
    schema: {
      type: "object",
      properties: {
        du: S.date("Début de la période (jour de Québec AAAA-MM-JJ)"),
        au: S.date("Fin de la période, incluse (jour de Québec AAAA-MM-JJ)"),
        resourceId: S.id("Employé"),
        projectId: S.id("Projet"),
        nonApprouvees: S.bool("Seulement les entrées non approuvées"),
        aConfirmer: S.bool("Seulement les pointages hors ligne à confirmer par le bureau"),
      },
    },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const { debut, fin } = periode(a);
      const { db } = await prismaOrg();
      const where = {
        clockIn: { gte: debut, lte: fin },
        ...(strOu(a.resourceId) ? { resourceId: str(a.resourceId) } : {}),
        ...(strOu(a.projectId) ? { projectId: str(a.projectId) } : {}),
        ...(booleen(a.nonApprouvees) ? { approved: false } : {}),
        ...(booleen(a.aConfirmer) ? { approved: false, note: { contains: NOTE_A_CONFIRMER } } : {}),
      };
      const [rows, total, somme] = await Promise.all([
        db.timeClockEntry.findMany({
          where,
          orderBy: { clockIn: "desc" },
          take: 50,
          select: {
            id: true, clockIn: true, clockOut: true, heuresTravaillees: true, method: true, withinGeofence: true, approved: true, note: true,
            horsLigne: true, clockInAppareil: true, clockOutAppareil: true,
            resource: { select: { id: true, nom: true } }, project: { select: { id: true, name: true } }, task: { select: { id: true, nom: true } },
          },
        }),
        db.timeClockEntry.count({ where }),
        db.timeClockEntry.aggregate({ where, _sum: { heuresTravaillees: true } }),
      ]);
      return {
        periode: { du: debut.toISOString(), au: fin.toISOString() },
        nombre: total,
        affichees: rows.length,
        totalHeures: dec(somme._sum.heuresTravaillees) ?? 0,
        entrees: rows.map((r) => ({ ...r, heuresTravaillees: dec(r.heuresTravaillees), aConfirmer: !r.approved && estAConfirmer(r.note) })),
      };
    },
  },
  {
    nom: "pointage.heuresParProjet",
    module: "pointage",
    categorie: "lecture",
    description: "Heures pointées (entrées fermées) par projet et par employé sur une période (défaut : 14 derniers jours), avec le coût de main-d'œuvre selon le coût horaire de chaque employé.",
    schema: { type: "object", properties: { du: S.date("Début (jour de Québec AAAA-MM-JJ)"), au: S.date("Fin incluse (jour de Québec AAAA-MM-JJ)"), projectId: S.id("Limiter à un projet") } },
    appeler: async (a) => {
      await exigerRole("ADMIN", "OFFICE");
      const { debut, fin } = periode(a);
      const { db } = await prismaOrg();
      const groupes = await db.timeClockEntry.groupBy({
        by: ["projectId", "resourceId"],
        where: { clockIn: { gte: debut, lte: fin }, clockOut: { not: null }, ...(strOu(a.projectId) ? { projectId: str(a.projectId) } : {}) },
        _sum: { heuresTravaillees: true },
        _count: { _all: true },
      });
      const projetIds = [...new Set(groupes.map((g) => g.projectId).filter((x): x is string => !!x))];
      const resIds = [...new Set(groupes.map((g) => g.resourceId))];
      const [projets, ressources] = await Promise.all([
        db.project.findMany({ where: { id: { in: projetIds } }, select: { id: true, name: true } }),
        db.resource.findMany({ where: { id: { in: resIds } }, select: { id: true, nom: true, coutHoraire: true } }),
      ]);
      const nomP = new Map(projets.map((p) => [p.id, p.name]));
      const res = new Map(ressources.map((r) => [r.id, r]));
      const parProjet = new Map<string, { projectId: string | null; projet: string; heures: number; cout: number; employes: { employe: string; heures: number; entrees: number }[] }>();
      for (const g of groupes) {
        const cle = g.projectId ?? "";
        const p = parProjet.get(cle) ?? { projectId: g.projectId, projet: g.projectId ? nomP.get(g.projectId) ?? g.projectId : "(sans projet)", heures: 0, cout: 0, employes: [] };
        const h = dec(g._sum.heuresTravaillees) ?? 0;
        const r = res.get(g.resourceId);
        p.heures += h;
        p.cout += h * (dec(r?.coutHoraire) ?? 0);
        p.employes.push({ employe: r?.nom ?? g.resourceId, heures: Math.round(h * 100) / 100, entrees: g._count._all });
        parProjet.set(cle, p);
      }
      return {
        periode: { du: debut.toISOString(), au: fin.toISOString() },
        projets: [...parProjet.values()]
          .map((p) => ({ ...p, heures: Math.round(p.heures * 100) / 100, cout: Math.round(p.cout * 100) / 100 }))
          .sort((x, y) => y.heures - x.heures)
          .slice(0, 50),
      };
    },
  },
];
