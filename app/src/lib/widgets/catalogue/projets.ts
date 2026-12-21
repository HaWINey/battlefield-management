/**
 * Widgets PROJETS et CHANTIER (vague 18). Lecture seule par `ctx.db`, sauf les lectures existantes réutilisées (santé,
 * projection, garanties, étapes du tableau) qui lisent par le client de l'organisation courante (prismaOrg).
 *
 * Accès : SUPERADMIN / ADMIN / OFFICE tout ; CHARGE_PROJET ses projets (filtreProjetsVisibles) ; COMPTABLE en lecture ;
 * FIELD seulement ses chantiers (une tâche du Gantt lui est confiée) et JAMAIS de montant. Client : prénom + ville au plus.
 * Garanties qui expirent : liste seulement, aucune relance (décision de l'admin du 2026-12-02).
 */
import type { Prisma, ProjectStatus, Role } from "@prisma/client";
import type { CtxWidget, DefinitionWidget, DonneesWidget, LigneWidget, OptionWidget, TailleWidget, Ton } from "../types";
import { jourQuebec, plusJours, versDate, versJour, type Jour } from "@/lib/projects/calendrier";
import { debutJourQuebec, lundiDe } from "@/lib/fuseau-quebec";
import { jourEcheance } from "@/lib/jour-echeance";
import { filtreProjetsVisibles } from "@/lib/securite/permissions";

// ── Rôles ────────────────────────────────────────────────────────────────────────────────────────────────────────
const BUREAU: Role[] = ["SUPERADMIN", "ADMIN", "OFFICE"];
const GESTION: Role[] = [...BUREAU, "CHARGE_PROJET"];
const LECTURE: Role[] = [...GESTION, "COMPTABLE"];
/** Sans aucun montant : le terrain y a droit (ses chantiers seulement). */
const TOUS: Role[] = [...LECTURE, "FIELD"];
const FINANCE: Role[] = [...BUREAU, "COMPTABLE"];
const voitArgent = (ctx: CtxWidget) => FINANCE.includes(ctx.utilisateur.role);
const estTerrain = (ctx: CtxWidget) => ctx.utilisateur.role === "FIELD";

// ── Aides ────────────────────────────────────────────────────────────────────────────────────────────────────────
/** Lien de la liste « en rouge », les plus malades d'abord (même lien que le tableau de bord, lib/projects/sante-liste.ts). */
export const LIEN_PROJETS_ROUGES = "/projets?filtre=rouge&tri=sante";
const FERMES: ProjectStatus[] = ["TERMINE", "ANNULE"];

/** Tâche du Gantt confiée à la personne (directement ou par sa fiche d'employé). */
const tacheAMoi = (ctx: CtxWidget): Prisma.ScheduleTaskWhereInput => ({
  OR: [{ assignedToUserId: ctx.utilisateur.id }, { assignments: { some: { resource: { userId: ctx.utilisateur.id } } } }],
});

/** Projets que la personne peut voir : CHARGE_PROJET les siens, FIELD ceux où une tâche lui est confiée, sinon tous. */
export function projetsVisibles(ctx: CtxWidget): Prisma.ProjectWhereInput {
  if (estTerrain(ctx)) return { scheduleTasks: { some: tacheAMoi(ctx) } };
  return filtreProjetsVisibles({ id: ctx.utilisateur.id, role: ctx.utilisateur.role });
}
/** Projets actifs (planifiés ou en cours, non archivés) visibles. */
const actifs = (ctx: CtxWidget): Prisma.ProjectWhereInput => ({ status: { in: ["PLANIFIE", "EN_COURS"] }, archivedAt: null, ...projetsVisibles(ctx) });
/** Projets non fermés (pause comprise) visibles. */
const ouverts = (ctx: CtxWidget): Prisma.ProjectWhereInput => ({ status: { notIn: FERMES }, archivedAt: null, ...projetsVisibles(ctx) });

const lienProjet = (ctx: CtxWidget, id: string, terrain = "/m/jour") => (estTerrain(ctx) ? terrain : `/projets/${id}`);
const nomProjet = (p: { numero: string | null; name: string }) => (p.numero ? `${p.numero} · ${p.name}` : p.name);
const prenom = (nom: string | null | undefined) => (nom ?? "").trim().split(/\s+/)[0] || "Client";
const jourCourt = (j: Jour) => new Date(`${j}T12:00:00Z`).toLocaleDateString("fr-CA", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const argent = (n: number) => n.toLocaleString("fr-CA", { style: "currency", currency: "CAD", maximumFractionDigits: 0 });
const heures = (h: number) => `${(Math.round(h * 10) / 10).toLocaleString("fr-CA")} h`;
const ecartJours = (a: Jour, b: Jour) => Math.round((versDate(b).getTime() - versDate(a).getTime()) / 86_400_000);
const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;

const OPT_LIGNES: OptionWidget = { cle: "lignes", libelle: "Nombre de lignes", type: "nombre", defaut: 6, min: 3, max: 12 };
const OPT_PROJET: OptionWidget = { cle: "projet", libelle: "Projet (numéro ou nom)", type: "texte", defaut: "", max: 80 };
const OPT_SEMAINE: OptionWidget = { cle: "semaine", libelle: "Semaine", type: "choix", defaut: "cette", choix: [{ valeur: "cette", libelle: "Cette semaine" }, { valeur: "prochaine", libelle: "La semaine prochaine" }] };

/** Nombre de lignes à rendre (borné à 12 ; 3 au plus en petit). */
export function nbLignes(o: Record<string, string | number | boolean>, taille: TailleWidget, defaut = 6): number {
  const n = Math.round(Number(o.lignes ?? defaut));
  const borne = Math.min(12, Math.max(1, Number.isFinite(n) ? n : defaut));
  return taille === "petit" ? Math.min(3, borne) : borne;
}
function nombreOpt(o: Record<string, string | number | boolean>, cle: string, defaut: number, min: number, max: number): number {
  const n = Math.round(Number(o[cle] ?? defaut));
  return Math.min(max, Math.max(min, Number.isFinite(n) ? n : defaut));
}
/** Liste, ou chiffre en petit ; `total` = compte réel (peut dépasser les lignes lues). */
function rendre(taille: TailleWidget, a: { lignes: LigneWidget[]; total?: number; max: number; vide: string; lien: string; libelle: string; ton?: Ton }): DonneesWidget {
  const total = a.total ?? a.lignes.length;
  if (!total) return { genre: "vide", message: a.vide, lien: a.lien };
  if (taille === "petit") return { genre: "chiffre", valeur: String(total), libelle: a.libelle, ton: a.ton, lien: a.lien };
  const lignes = a.lignes.slice(0, a.max);
  return { genre: "liste", lignes, lien: a.lien, ...(total > lignes.length ? { plus: total - lignes.length } : {}) };
}
/** Bornes d'une semaine (lundi → lundi suivant) en jours de Québec. */
function semaine(ctx: CtxWidget, o: Record<string, string | number | boolean>): { lundi: Jour; suivant: Jour } {
  const lundi = plusJours(lundiDe(jourQuebec(ctx.maintenant)), o.semaine === "prochaine" ? 7 : 0);
  return { lundi, suivant: plusJours(lundi, 7) };
}
/** Projet épinglé par l'option (id, numéro ou nom), parmi les projets visibles. */
async function projetEpingle(ctx: CtxWidget, o: Record<string, string | number | boolean>) {
  const q = String(o.projet ?? "").trim();
  if (!q) return null;
  return ctx.db.project.findFirst({
    where: { AND: [projetsVisibles(ctx), { archivedAt: null }, { OR: [{ id: q }, { numero: q }, { name: { contains: q, mode: "insensitive" } }] }] },
    orderBy: { updatedAt: "desc" },
    select: { id: true, numero: true, name: true, status: true },
  });
}
/** Lignes groupées par projet (compte par chantier), les plus chargés d'abord. */
function parProjet(ctx: CtxWidget, rangs: { projectId: string; project: { numero: string | null; name: string } }[], mot: string, terrain?: string): LigneWidget[] {
  const m = new Map<string, { p: { numero: string | null; name: string }; n: number }>();
  for (const r of rangs) {
    const e = m.get(r.projectId);
    if (e) e.n++;
    else m.set(r.projectId, { p: r.project, n: 1 });
  }
  return [...m].sort((a, b) => b[1].n - a[1].n).map(([id, e]) => ({ titre: nomProjet(e.p), valeur: pluriel(e.n, mot), lien: lienProjet(ctx, id, terrain) }));
}
const LIB_STATUT: Record<ProjectStatus, string> = { PLANIFIE: "Planifiés", EN_COURS: "En cours", EN_PAUSE: "En pause", TERMINE: "Terminés", ANNULE: "Annulés" };
const LIB_ATTENTE: Record<string, string> = { CLIENT: "Attend le client", FOURNISSEUR: "Attend un fournisseur", NOUS: "Attend l'équipe" };
const SELECT_P = { id: true, numero: true, name: true } as const;
const base = { categorie: "projets" as const, fonction: "projets" };

// ── Santé (finances) ─────────────────────────────────────────────────────────────────────────────────────────────
async function santes(ctx: CtxWidget) {
  const { santesProjets } = await import("@/lib/projects/sante");
  return [...(await santesProjets(undefined, ctx.maintenant)).values()];
}

const enRouge: DefinitionWidget = {
  ...base, id: "projets.en-rouge", titre: "Projets en rouge", icone: "Siren", roles: FINANCE, tailles: ["petit", "moyen", "grand"], options: [OPT_LIGNES], fraicheurS: 600,
  description: "Les projets actifs dont la santé est au rouge (fin dépassée, coût dépassé, dépôt en retard…), avec la raison principale.",
  charger: async (ctx, o, t) => {
    const rouges = (await santes(ctx)).filter((s) => s.niveau === "rouge");
    const lignes = rouges.map((s) => ({ titre: s.nom, sous: s.raisons[0], ton: "alerte" as const, lien: `/projets/${s.projectId}` }));
    return rendre(t, { lignes, max: nbLignes(o, t), vide: "Aucun projet en rouge.", lien: LIEN_PROJETS_ROUGES, libelle: rouges.length > 1 ? "projets en rouge" : "projet en rouge", ton: "alerte" });
  },
};

const santeRepartition: DefinitionWidget = {
  ...base, id: "projets.sante", titre: "Santé des projets", icone: "HeartPulse", roles: FINANCE, tailles: ["petit", "moyen"], fraicheurS: 600,
  description: "Combien de projets actifs sont au vert, au jaune et au rouge.",
  charger: async (ctx) => {
    const s = await santes(ctx);
    if (!s.length) return { genre: "vide", message: "Aucun projet actif.", lien: "/projets" };
    const n = (niv: string) => s.filter((x) => x.niveau === niv).length;
    return { genre: "repartition", libelle: `${pluriel(s.length, "projet")} actif${s.length > 1 ? "s" : ""}`, lien: "/projets?tri=sante", parts: [
      { etiquette: "Vert", valeur: n("vert"), ton: "bon" }, { etiquette: "Jaune", valeur: n("jaune"), ton: "attention" }, { etiquette: "Rouge", valeur: n("rouge"), ton: "alerte" },
    ] };
  },
};

// ── Vue d'ensemble ───────────────────────────────────────────────────────────────────────────────────────────────
const enCours: DefinitionWidget = {
  ...base, id: "projets.en-cours", titre: "Projets en cours", icone: "HardHat", roles: TOUS, tailles: ["petit", "moyen", "grand"], fraicheurS: 300,
  description: "Les projets en cours (ou aussi les planifiés), avec la ville et la fin prévue.",
  options: [{ cle: "quoi", libelle: "Projets", type: "choix", defaut: "EN_COURS", choix: [{ valeur: "EN_COURS", libelle: "En cours" }, { valeur: "actifs", libelle: "Planifiés et en cours" }] }, OPT_LIGNES],
  charger: async (ctx, o, t) => {
    const where: Prisma.ProjectWhereInput = o.quoi === "actifs" ? actifs(ctx) : { status: "EN_COURS", archivedAt: null, ...projetsVisibles(ctx) };
    const max = nbLignes(o, t);
    const [total, ps] = await Promise.all([
      ctx.db.project.count({ where }),
      ctx.db.project.findMany({ where, orderBy: { dateFin: "asc" }, take: max, select: { ...SELECT_P, city: true, dateFin: true } }),
    ]);
    const lignes = ps.map((p) => ({ titre: nomProjet(p), sous: [p.city, p.dateFin ? `fin prévue ${jourCourt(versJour(p.dateFin))}` : null].filter(Boolean).join(" · ") || undefined, lien: lienProjet(ctx, p.id) }));
    return rendre(t, { lignes, total, max, vide: "Aucun projet en cours.", lien: estTerrain(ctx) ? "/m/jour" : "/projets", libelle: total > 1 ? "projets en cours" : "projet en cours" });
  },
};

function projetsDeLaSemaine(champ: "dateDebut" | "dateFin", id: string, titre: string, description: string, icone: string, vide: string): DefinitionWidget {
  return {
    ...base, id, titre, description, icone, roles: TOUS, tailles: ["petit", "moyen", "grand"], options: [OPT_SEMAINE, OPT_LIGNES], fraicheurS: 900,
    charger: async (ctx, o, t) => {
      const { lundi, suivant } = semaine(ctx, o);
      const borne = { gte: versDate(lundi), lt: versDate(suivant) };
      const where: Prisma.ProjectWhereInput = { ...ouverts(ctx), ...(champ === "dateDebut" ? { dateDebut: borne } : { dateFin: borne }) };
      const orderBy: Prisma.ProjectOrderByWithRelationInput = champ === "dateDebut" ? { dateDebut: "asc" } : { dateFin: "asc" };
      const ps = await ctx.db.project.findMany({ where, orderBy, take: 40, select: { ...SELECT_P, city: true, dateDebut: true, dateFin: true } });
      const lignes = ps.map((p) => ({ titre: nomProjet(p), sous: p.city ?? undefined, valeur: p[champ] ? jourCourt(versJour(p[champ]!)) : undefined, lien: lienProjet(ctx, p.id) }));
      return rendre(t, { lignes, max: nbLignes(o, t), vide, lien: estTerrain(ctx) ? "/m/jour" : "/planification", libelle: ps.length > 1 ? "projets" : "projet" });
    },
  };
}

const enAttente: DefinitionWidget = {
  ...base, id: "projets.en-attente", titre: "Projets en attente", icone: "Hourglass", roles: LECTURE, tailles: ["petit", "moyen", "grand"], fraicheurS: 600,
  description: "Les projets bloqués en attente du client, d'un fournisseur ou de l'équipe, et depuis combien de jours.",
  options: [{ cle: "qui", libelle: "En attente de", type: "choix", defaut: "tous", choix: [{ valeur: "tous", libelle: "Tous" }, { valeur: "CLIENT", libelle: "Client" }, { valeur: "FOURNISSEUR", libelle: "Fournisseur" }, { valeur: "NOUS", libelle: "L'équipe" }] }, OPT_LIGNES],
  charger: async (ctx, o, t) => {
    const qui = (["CLIENT", "FOURNISSEUR", "NOUS"] as const).find((x) => x === o.qui) ?? null;
    const ps = await ctx.db.project.findMany({
      where: { ...ouverts(ctx), ...(qui ? { attenteDe: qui } : { attenteDe: { not: null } }) },
      orderBy: { attenteDepuis: "asc" }, take: 40, select: { ...SELECT_P, attenteDe: true, attenteNote: true, attenteDepuis: true },
    });
    const auj = jourQuebec(ctx.maintenant);
    const lignes = ps.map((p) => {
      const j = p.attenteDepuis ? ecartJours(jourQuebec(p.attenteDepuis), auj) : null;
      return { titre: nomProjet(p), sous: [LIB_ATTENTE[p.attenteDe ?? ""] ?? "En attente", p.attenteNote].filter(Boolean).join(" · "), valeur: j != null ? `${j} j` : undefined, ton: (j != null && j > 7 ? "attention" : "neutre") as Ton, lien: `/projets/${p.id}` };
    });
    return rendre(t, { lignes, max: nbLignes(o, t), vide: "Aucun projet en attente.", lien: "/projets", libelle: "en attente", ton: "attention" });
  },
};

const parStatut: DefinitionWidget = {
  ...base, id: "projets.par-statut", titre: "Projets par statut", icone: "PieChart", roles: LECTURE, tailles: ["petit", "moyen"], fraicheurS: 900,
  description: "La répartition des projets : planifiés, en cours, en pause (et terminés si tu veux).",
  options: [{ cle: "termines", libelle: "Inclure terminés et annulés", type: "bascule", defaut: false }],
  charger: async (ctx, o) => {
    const rangs = await ctx.db.project.groupBy({ by: ["status"], where: { archivedAt: null, ...projetsVisibles(ctx), ...(o.termines ? {} : { status: { notIn: FERMES } }) }, _count: { _all: true } });
    const parts = (Object.keys(LIB_STATUT) as ProjectStatus[]).map((s) => ({ etiquette: LIB_STATUT[s], valeur: rangs.find((r) => r.status === s)?._count._all ?? 0 })).filter((p) => p.valeur > 0);
    if (!parts.length) return { genre: "vide", message: "Aucun projet.", lien: "/projets" };
    return { genre: "repartition", parts, libelle: "Projets", lien: "/projets" };
  },
};

// ── Projet épinglé ───────────────────────────────────────────────────────────────────────────────────────────────
const epingle: DefinitionWidget = {
  ...base, id: "projets.epingle", titre: "Mon projet épinglé", icone: "Pin", roles: TOUS, tailles: ["petit", "moyen", "grand"], options: [OPT_PROJET], fraicheurS: 300,
  description: "Un projet de ton choix : avancement des tâches, prochaine tâche et à-faire ouverts. Aucun montant.",
  charger: async (ctx, o) => {
    const p = await projetEpingle(ctx, o);
    if (!p) return { genre: "vide", message: String(o.projet ?? "").trim() ? "Projet introuvable (ou pas à toi)." : "Choisis un projet dans les réglages du widget." };
    const [taches, ouvertsN] = await Promise.all([
      ctx.db.scheduleTask.findMany({ where: { projectId: p.id, isMilestone: false }, orderBy: [{ dateDebut: "asc" }, { ordre: "asc" }], take: 200, select: { nom: true, progression: true, termineeLe: true, dateDebut: true } }),
      ctx.db.todo.count({ where: { projectId: p.id, statut: { not: "FAIT" } } }),
    ]);
    const prog = (x: { progression: number; termineeLe: Date | null }) => (x.termineeLe ? 100 : Math.min(100, Math.max(0, x.progression)));
    const valeur = taches.length ? Math.round(taches.reduce((s, x) => s + prog(x), 0) / taches.length) : 0;
    const prochaine = taches.find((x) => prog(x) < 100);
    const texte = [prochaine ? `Prochaine : ${prochaine.nom} (${jourCourt(versJour(prochaine.dateDebut))})` : taches.length ? "Toutes les tâches sont faites" : "Aucune tâche planifiée", pluriel(ouvertsN, "à-faire ouvert")].join(" · ");
    return { genre: "progression", valeur, cible: 100, libelle: nomProjet(p), texte, ton: valeur >= 100 ? "bon" : "neutre", lien: lienProjet(ctx, p.id) };
  },
};

const margeEpingle: DefinitionWidget = {
  ...base, id: "projets.marge-epingle", titre: "Marge d'un projet", icone: "Percent", roles: FINANCE, tailles: ["petit", "moyen"], options: [OPT_PROJET], fraicheurS: 900,
  description: "La marge prévue d'un projet de ton choix comparée à la marge finale projetée (coûts réels, engagés et à venir).",
  charger: async (ctx, o) => {
    const p = await projetEpingle(ctx, o);
    if (!p) return { genre: "vide", message: String(o.projet ?? "").trim() ? "Projet introuvable." : "Choisis un projet dans les réglages du widget." };
    const { projectionProjet } = await import("@/lib/projects/projection-donnees");
    const pr = await projectionProjet(p.id);
    const lien = `/projets/${p.id}`;
    if (!pr || pr.margeFinalePct == null) return { genre: "texte", texte: "Marge inconnue", sous: `${nomProjet(p)} : pas de prix de vente connu.`, lien };
    const e = pr.ecartPoints;
    const sens: "hausse" | "baisse" | "stable" = e != null && e > 0 ? "hausse" : e != null && e < 0 ? "baisse" : "stable";
    return {
      genre: "chiffre", valeur: `${pr.margeFinalePct.toLocaleString("fr-CA")} %`, libelle: `Marge projetée · ${nomProjet(p)}`, lien,
      sous: pr.margePrevuePct != null ? `Prévue ${pr.margePrevuePct.toLocaleString("fr-CA")} %${pr.margeFinale != null ? ` · ${argent(pr.margeFinale)}` : ""}` : undefined,
      ton: pr.alerte ? (pr.alerte.niveau === "rouge" ? "alerte" : "attention") : "bon",
      ...(e != null ? { tendance: { sens, texte: `${e > 0 ? "+" : ""}${e.toLocaleString("fr-CA")} pts` } } : {}),
    };
  },
};

// ── Tâches du Gantt et à-faire ───────────────────────────────────────────────────────────────────────────────────
/** Filtre des tâches : projets visibles, et pour le terrain seulement SES tâches. */
const tachesVisibles = (ctx: CtxWidget): Prisma.ScheduleTaskWhereInput => ({ project: actifs(ctx), ...(estTerrain(ctx) ? tacheAMoi(ctx) : {}) });
const SELECT_T = { id: true, nom: true, dateDebut: true, dateFin: true, projectId: true, project: { select: { numero: true, name: true, city: true } } } as const;

const tachesEnRetard: DefinitionWidget = {
  ...base, id: "projets.taches-en-retard", titre: "Tâches de chantier en retard", icone: "CalendarX", roles: TOUS, tailles: ["petit", "moyen", "grand"], options: [OPT_LIGNES], fraicheurS: 600,
  description: "Les tâches du Gantt dont la fin prévue est passée et qui ne sont pas terminées.",
  charger: async (ctx, o, t) => {
    const auj = jourQuebec(ctx.maintenant);
    const where: Prisma.ScheduleTaskWhereInput = { ...tachesVisibles(ctx), isMilestone: false, termineeLe: null, progression: { lt: 100 }, dateFin: { lt: versDate(auj) } };
    const max = nbLignes(o, t);
    const [total, ts] = await Promise.all([ctx.db.scheduleTask.count({ where }), ctx.db.scheduleTask.findMany({ where, orderBy: { dateFin: "asc" }, take: max, select: SELECT_T })]);
    const lignes = ts.map((x) => ({ titre: x.nom, sous: nomProjet(x.project), valeur: `${ecartJours(versJour(x.dateFin), auj)} j`, ton: "alerte" as const, lien: lienProjet(ctx, x.projectId) }));
    return rendre(t, { lignes, total, max, vide: "Aucune tâche en retard.", lien: estTerrain(ctx) ? "/m/jour" : "/planification", libelle: "en retard", ton: "alerte" });
  },
};

const tachesDuJour: DefinitionWidget = {
  ...base, id: "projets.taches-du-jour", titre: "Tâches du jour sur les chantiers", icone: "ListChecks", roles: TOUS, tailles: ["petit", "moyen", "grand"], fraicheurS: 300,
  description: "Les tâches du Gantt prévues aujourd'hui (ou demain), tous chantiers confondus — les tiennes seulement pour le terrain.",
  options: [{ cle: "jour", libelle: "Jour", type: "choix", defaut: "aujourdhui", choix: [{ valeur: "aujourdhui", libelle: "Aujourd'hui" }, { valeur: "demain", libelle: "Demain" }] }, OPT_LIGNES],
  charger: async (ctx, o, t) => {
    const j = versDate(plusJours(jourQuebec(ctx.maintenant), o.jour === "demain" ? 1 : 0));
    const where: Prisma.ScheduleTaskWhereInput = { ...tachesVisibles(ctx), isMilestone: false, termineeLe: null, dateDebut: { lte: j }, dateFin: { gte: j } };
    const max = nbLignes(o, t);
    const [total, ts] = await Promise.all([ctx.db.scheduleTask.count({ where }), ctx.db.scheduleTask.findMany({ where, orderBy: [{ projectId: "asc" }, { ordre: "asc" }], take: max, select: SELECT_T })]);
    const lignes = ts.map((x) => ({ titre: x.nom, sous: [nomProjet(x.project), x.project.city].filter(Boolean).join(" · "), lien: lienProjet(ctx, x.projectId) }));
    return rendre(t, { lignes, total, max, vide: "Aucune tâche prévue ce jour-là.", lien: estTerrain(ctx) ? "/m/jour" : "/planification", libelle: total > 1 ? "tâches" : "tâche" });
  },
};

const jalons: DefinitionWidget = {
  ...base, id: "projets.jalons", titre: "Jalons à venir", icone: "Flag", roles: TOUS, tailles: ["moyen", "grand"], fraicheurS: 900,
  description: "Les jalons du Gantt des prochains jours (14 par défaut), tous chantiers.",
  options: [{ cle: "jours", libelle: "Jours à venir", type: "nombre", defaut: 14, min: 1, max: 60 }, OPT_LIGNES],
  charger: async (ctx, o, t) => {
    const auj = jourQuebec(ctx.maintenant);
    const where: Prisma.ScheduleTaskWhereInput = { ...tachesVisibles(ctx), isMilestone: true, termineeLe: null, dateDebut: { gte: versDate(auj), lte: versDate(plusJours(auj, nombreOpt(o, "jours", 14, 1, 60))) } };
    const ts = await ctx.db.scheduleTask.findMany({ where, orderBy: { dateDebut: "asc" }, take: 40, select: SELECT_T });
    const lignes = ts.map((x) => ({ titre: x.nom, sous: nomProjet(x.project), valeur: jourCourt(versJour(x.dateDebut)), lien: lienProjet(ctx, x.projectId) }));
    return rendre(t, { lignes, max: nbLignes(o, t), vide: "Aucun jalon à venir.", lien: "/planification", libelle: "jalons" });
  },
};

/** À-faire de projet ouverts (titre possiblement chiffré, ex. « Dépôt de … à recevoir » : jamais au terrain). */
async function aFaireProjets(ctx: CtxWidget, o: Record<string, string | number | boolean>, t: TailleWidget, filtre: Prisma.TodoWhereInput, a: { vide: string; libelle: string; enRetardSeulement?: boolean }): Promise<DonneesWidget> {
  const auj = jourQuebec(ctx.maintenant);
  const todos = await ctx.db.todo.findMany({
    where: { ...filtre, statut: { not: "FAIT" }, project: ouverts(ctx), ...(a.enRetardSeulement ? { echeance: { lt: versDate(plusJours(auj, 1)) } } : {}) },
    orderBy: { echeance: "asc" }, take: 60, select: { titre: true, echeance: true, projectId: true, project: { select: { numero: true, name: true } } },
  });
  const lignes = todos
    .map((x) => ({ x, j: x.echeance ? jourEcheance(x.echeance) : null }))
    .filter(({ j }) => !a.enRetardSeulement || (j != null && j < auj))
    .map(({ x, j }) => ({ titre: x.titre, sous: x.project ? nomProjet(x.project) : undefined, valeur: j ? jourCourt(j) : undefined, ton: (j && j < auj ? "alerte" : "neutre") as Ton, lien: x.projectId ? `/projets/${x.projectId}` : "/taches" }));
  return rendre(t, { lignes, max: nbLignes(o, t), vide: a.vide, lien: "/taches", libelle: a.libelle, ton: a.enRetardSeulement ? "alerte" : undefined });
}

const aFaireEnRetard: DefinitionWidget = {
  ...base, id: "projets.a-faire-en-retard", titre: "À-faire de projet en retard", icone: "AlarmClock", roles: LECTURE, tailles: ["petit", "moyen", "grand"], options: [OPT_LIGNES], fraicheurS: 600,
  description: "Les à-faire rattachés à un projet dont l'échéance est passée.",
  charger: (ctx, o, t) => aFaireProjets(ctx, o, t, { projectId: { not: null } }, { vide: "Aucun à-faire en retard.", libelle: "en retard", enRetardSeulement: true }),
};

const demarrage: DefinitionWidget = {
  ...base, id: "projets.demarrage-a-faire", titre: "À-faire du démarrage", icone: "Rocket", roles: LECTURE, fonction: "demarrage_projet", tailles: ["petit", "moyen", "grand"], options: [OPT_LIGNES], fraicheurS: 600,
  description: "Les à-faire créés par le plan de démarrage (dépôt, permis, commandes…) pas encore faits.",
  charger: (ctx, o, t) => aFaireProjets(ctx, o, t, { origine: { in: ["AUTO_ESTIMATION", "GABARIT"] } }, { vide: "Le démarrage est à jour.", libelle: "à faire" }),
};

const avisAFaire: DefinitionWidget = {
  ...base, id: "projets.avis-a-faire", titre: "Demandes d'avis à faire", icone: "Star", roles: GESTION, tailles: ["petit", "moyen"], options: [OPT_LIGNES], fraicheurS: 900,
  description: "Les projets où il reste à demander un avis Google au client (tâche « demande d'avis » ouverte). Rien n'est envoyé d'ici.",
  charger: (ctx, o, t) => aFaireProjets(ctx, o, t, { origine: "AVIS_CLIENT" }, { vide: "Aucune demande d'avis en attente.", libelle: "avis à demander" }),
};

// ── Achats ───────────────────────────────────────────────────────────────────────────────────────────────────────
function achats(statut: "A_ACHETER" | "COMMANDE", id: string, titre: string, description: string, icone: string, vide: string): DefinitionWidget {
  return {
    ...base, id, titre, description, icone, roles: TOUS, fonction: "demarrage_projet", tailles: ["petit", "moyen", "grand"], options: [OPT_LIGNES], fraicheurS: 600,
    charger: async (ctx, o, t) => {
      const auj = jourQuebec(ctx.maintenant);
      const where: Prisma.ShoppingItemWhereInput = { statut, project: ouverts(ctx) };
      const max = nbLignes(o, t);
      const [total, items] = await Promise.all([
        ctx.db.shoppingItem.count({ where }),
        ctx.db.shoppingItem.findMany({
          where, orderBy: statut === "A_ACHETER" ? [{ dateCommandeAuPlusTard: "asc" }, { ordre: "asc" }] : [{ dateRequise: "asc" }, { ordre: "asc" }], take: max,
          select: { description: true, quantite: true, unite: true, dateCommandeAuPlusTard: true, dateRequise: true, projectId: true, project: { select: { numero: true, name: true } } },
        }),
      ]);
      const lignes = items.map((x) => {
        const d = statut === "A_ACHETER" ? x.dateCommandeAuPlusTard : x.dateRequise;
        const j = d ? versJour(d) : null;
        return { titre: x.description, sous: `${Number(x.quantite).toLocaleString("fr-CA")} ${x.unite} · ${nomProjet(x.project)}`, valeur: j ? `${statut === "A_ACHETER" ? "avant" : "requis"} ${jourCourt(j)}` : undefined, ton: (j && j < auj ? "alerte" : "neutre") as Ton, lien: lienProjet(ctx, x.projectId, "/m/achats") };
      });
      return rendre(t, { lignes, total, max, vide, lien: estTerrain(ctx) ? "/m/achats" : "/projets", libelle: statut === "A_ACHETER" ? "à commander" : "à recevoir" });
    },
  };
}

const bonsOuverts: DefinitionWidget = {
  ...base, id: "projets.bons-ouverts", titre: "Bons de commande ouverts", icone: "FileText", roles: LECTURE, tailles: ["petit", "moyen", "grand"], options: [OPT_LIGNES], fraicheurS: 900,
  description: "Les bons de commande émis pas encore reçus en entier. Montants pour la direction et la comptabilité seulement.",
  charger: async (ctx, o, t) => {
    const where: Prisma.PurchaseOrderWhereInput = { status: { in: ["ENVOYE", "RECU_PARTIEL"] }, project: { archivedAt: null, ...projetsVisibles(ctx) } };
    const max = nbLignes(o, t);
    const [total, bons] = await Promise.all([
      ctx.db.purchaseOrder.count({ where }),
      ctx.db.purchaseOrder.findMany({ where, orderBy: { emisLe: "asc" }, take: max, select: { numero: true, fournisseur: true, montant: true, status: true, projectId: true, project: { select: { numero: true, name: true } } } }),
    ]);
    const lignes = bons.map((b) => ({ titre: `${b.numero} · ${b.fournisseur}`, sous: nomProjet(b.project), valeur: voitArgent(ctx) ? argent(Number(b.montant)) : b.status === "RECU_PARTIEL" ? "reçu en partie" : "émis", lien: `/projets/${b.projectId}` }));
    return rendre(t, { lignes, total, max, vide: "Aucun bon de commande ouvert.", lien: "/projets", libelle: "bons ouverts" });
  },
};

// ── Chantier ─────────────────────────────────────────────────────────────────────────────────────────────────────
const deficiences: DefinitionWidget = {
  ...base, id: "projets.deficiences", titre: "Déficiences ouvertes", icone: "Wrench", roles: TOUS, tailles: ["petit", "moyen", "grand"], options: [OPT_LIGNES], fraicheurS: 600,
  description: "Les retouches (déficiences) pas encore faites, comptées par chantier.",
  charger: async (ctx, o, t) => {
    const rangs = await ctx.db.punchListItem.findMany({ where: { statut: "A_FAIRE", project: { status: { not: "ANNULE" }, archivedAt: null, ...projetsVisibles(ctx) } }, take: 300, select: { projectId: true, project: { select: { numero: true, name: true } } } });
    if (t === "petit") return rangs.length ? { genre: "chiffre", valeur: String(rangs.length), libelle: rangs.length > 1 ? "déficiences ouvertes" : "déficience ouverte", ton: "attention", lien: estTerrain(ctx) ? "/m/deficiences" : "/projets" } : { genre: "vide", message: "Aucune déficience ouverte." };
    return rendre(t, { lignes: parProjet(ctx, rangs, "à faire", "/m/deficiences"), max: nbLignes(o, t), vide: "Aucune déficience ouverte.", lien: estTerrain(ctx) ? "/m/deficiences" : "/projets", libelle: "chantiers" });
  },
};

const photosDuJour: DefinitionWidget = {
  ...base, id: "projets.photos-du-jour", titre: "Photos reçues aujourd'hui", icone: "Camera", roles: TOUS, tailles: ["petit", "moyen"], options: [OPT_LIGNES], fraicheurS: 300,
  description: "Combien de photos ont été ajoutées aujourd'hui, par chantier.",
  charger: async (ctx, o, t) => {
    const rangs = await ctx.db.document.findMany({
      where: { projectId: { not: null }, createdAt: { gte: debutJourQuebec(jourQuebec(ctx.maintenant)) }, OR: [{ categorie: "PHOTO" }, { type: { startsWith: "image" } }], project: { archivedAt: null, ...projetsVisibles(ctx) } },
      take: 500, select: { projectId: true, project: { select: { numero: true, name: true } } },
    });
    const avecProjet = rangs.filter((r): r is { projectId: string; project: { numero: string | null; name: string } } => !!r.projectId && !!r.project);
    if (t === "petit") return avecProjet.length ? { genre: "chiffre", valeur: String(avecProjet.length), libelle: avecProjet.length > 1 ? "photos aujourd'hui" : "photo aujourd'hui", lien: "/projets" } : { genre: "vide", message: "Aucune photo aujourd'hui." };
    return rendre(t, { lignes: parProjet(ctx, avecProjet, "photo"), max: nbLignes(o, t), vide: "Aucune photo aujourd'hui.", lien: estTerrain(ctx) ? "/m/jour" : "/projets", libelle: "chantiers" });
  },
};

const rapports: DefinitionWidget = {
  ...base, id: "projets.rapports-fin-journee", titre: "Rapports de fin de journée", icone: "ClipboardCheck", roles: GESTION, tailles: ["petit", "moyen", "grand"], options: [{ cle: "jour", libelle: "Jour", type: "choix", defaut: "hier", choix: [{ valeur: "hier", libelle: "Hier" }, { valeur: "aujourdhui", libelle: "Aujourd'hui" }] }, OPT_LIGNES], fraicheurS: 900,
  description: "Les chantiers en cours qui ont reçu leur rapport de fin de journée, et ceux où il manque.",
  charger: async (ctx, o, t) => {
    const jour = plusJours(jourQuebec(ctx.maintenant), o.jour === "aujourdhui" ? 0 : -1);
    const [ps, logs] = await Promise.all([
      ctx.db.project.findMany({ where: { status: "EN_COURS", archivedAt: null, ...projetsVisibles(ctx) }, take: 60, select: SELECT_P }),
      // Date du rapport : le jour (minuit UTC) ou, pour d'anciens rapports, un instant de ce jour à Québec.
      ctx.db.dailyLog.findMany({ where: { date: { gte: versDate(jour), lt: debutJourQuebec(plusJours(jour, 1)) }, project: { status: "EN_COURS", archivedAt: null, ...projetsVisibles(ctx) } }, take: 300, select: { projectId: true } }),
    ]);
    if (!ps.length) return { genre: "vide", message: "Aucun chantier en cours.", lien: "/projets" };
    const recus = new Set(logs.map((l) => l.projectId));
    const manquants = ps.filter((p) => !recus.has(p.id));
    if (t !== "grand") return { genre: "repartition", libelle: `Rapports ${o.jour === "aujourdhui" ? "d'aujourd'hui" : "d'hier"}`, lien: "/projets", parts: [{ etiquette: "Reçus", valeur: ps.length - manquants.length, ton: "bon" }, { etiquette: "Manquants", valeur: manquants.length, ton: manquants.length ? "attention" : "neutre" }] };
    return rendre(t, { lignes: manquants.map((p) => ({ titre: nomProjet(p), valeur: "manquant", ton: "attention" as const, lien: `/projets/${p.id}` })), max: nbLignes(o, t), vide: "Tous les rapports sont reçus.", lien: "/projets", libelle: "manquants" });
  },
};

const heuresSemaine: DefinitionWidget = {
  ...base, id: "projets.heures-semaine", titre: "Heures pointées par chantier", icone: "Timer", roles: GESTION, fonction: "pointage", tailles: ["moyen", "grand"], options: [OPT_SEMAINE, OPT_LIGNES], fraicheurS: 600,
  description: "Les heures pointées sur chaque chantier cette semaine (heures seulement, aucun coût).",
  charger: async (ctx, o, t) => {
    const { lundi, suivant } = semaine(ctx, o);
    const es = await ctx.db.timeClockEntry.findMany({
      where: { projectId: { not: null }, clockIn: { gte: debutJourQuebec(lundi), lt: debutJourQuebec(suivant) }, project: { archivedAt: null, ...projetsVisibles(ctx) } },
      take: 2000, select: { projectId: true, clockIn: true, clockOut: true, heuresTravaillees: true, project: { select: { numero: true, name: true } } },
    });
    const m = new Map<string, { p: { numero: string | null; name: string }; h: number }>();
    for (const e of es) {
      if (!e.projectId || !e.project) continue;
      const h = e.heuresTravaillees != null ? Number(e.heuresTravaillees) : Math.max(0, ((e.clockOut ?? ctx.maintenant).getTime() - e.clockIn.getTime()) / 3_600_000);
      const x = m.get(e.projectId) ?? { p: e.project, h: 0 };
      x.h += h;
      m.set(e.projectId, x);
    }
    const lignes = [...m].sort((a, b) => b[1].h - a[1].h).map(([id, x]) => ({ titre: nomProjet(x.p), valeur: heures(x.h), lien: `/projets/${id}` }));
    if (!lignes.length) return { genre: "vide", message: "Aucune heure pointée cette semaine.", lien: "/pointage" };
    return rendre(t, { lignes, max: nbLignes(o, t), vide: "Aucune heure pointée.", lien: "/pointage", libelle: "chantiers" });
  },
};

const sousTraitants: DefinitionWidget = {
  ...base, id: "projets.sous-traitants-semaine", titre: "Sous-traitants attendus", icone: "Truck", roles: GESTION, tailles: ["petit", "moyen", "grand"], options: [OPT_SEMAINE, OPT_LIGNES], fraicheurS: 900,
  description: "Les entreprises sous-traitantes qui ont une tâche sur un chantier cette semaine.",
  charger: async (ctx, o, t) => {
    const { lundi, suivant } = semaine(ctx, o);
    const ts = await ctx.db.scheduleTask.findMany({
      where: { sousTraitantId: { not: null }, termineeLe: null, dateDebut: { lt: versDate(suivant) }, dateFin: { gte: versDate(lundi) }, project: actifs(ctx) },
      orderBy: { dateDebut: "asc" }, take: 200, select: { dateDebut: true, sousTraitantId: true, sousTraitant: { select: { nom: true } }, project: { select: { numero: true, name: true } } },
    });
    const m = new Map<string, { nom: string; debut: Date; chantiers: Set<string> }>();
    for (const x of ts) {
      if (!x.sousTraitantId || !x.sousTraitant) continue;
      const e = m.get(x.sousTraitantId) ?? { nom: x.sousTraitant.nom, debut: x.dateDebut, chantiers: new Set<string>() };
      e.chantiers.add(nomProjet(x.project));
      m.set(x.sousTraitantId, e);
    }
    const lignes = [...m.values()].map((e) => ({ titre: e.nom, sous: [...e.chantiers].join(", "), valeur: jourCourt(versJour(e.debut)), lien: "/planification" }));
    return rendre(t, { lignes, max: nbLignes(o, t), vide: "Aucun sous-traitant attendu.", lien: "/planification", libelle: lignes.length > 1 ? "sous-traitants" : "sous-traitant" });
  },
};

const sansTache: DefinitionWidget = {
  ...base, id: "projets.sans-tache", titre: "Projets sans tâche planifiée", icone: "CalendarOff", roles: LECTURE, tailles: ["petit", "moyen"], options: [OPT_LIGNES], fraicheurS: 1800,
  description: "Les projets actifs qui n'ont encore aucune tâche dans le Gantt.",
  charger: async (ctx, o, t) => {
    const where: Prisma.ProjectWhereInput = { AND: [actifs(ctx), { scheduleTasks: { none: {} } }] };
    const max = nbLignes(o, t);
    const [total, ps] = await Promise.all([ctx.db.project.count({ where }), ctx.db.project.findMany({ where, orderBy: { createdAt: "asc" }, take: max, select: SELECT_P })]);
    return rendre(t, { lignes: ps.map((p) => ({ titre: nomProjet(p), valeur: "à planifier", ton: "attention" as const, lien: `/projets/${p.id}` })), total, max, vide: "Tous les projets actifs ont un plan.", lien: "/projets", libelle: "sans plan", ton: "attention" });
  },
};

const datesAConfirmer: DefinitionWidget = {
  ...base, id: "projets.dates-a-confirmer", titre: "Dates de début à confirmer", icone: "CalendarClock", roles: LECTURE, fonction: "demarrage_projet", tailles: ["petit", "moyen", "grand"], options: [OPT_LIGNES], fraicheurS: 900,
  description: "Les projets signés dont la date de début n'est pas encore confirmée, les plus proches d'abord.",
  charger: async (ctx, o, t) => {
    const auj = jourQuebec(ctx.maintenant);
    const ds = await ctx.db.projectStart.findMany({ where: { dateDebutStatut: "A_CONFIRMER", project: actifs(ctx) }, orderBy: { dateDebutPrevue: "asc" }, take: 40, select: { projectId: true, dateDebutPrevue: true, project: { select: { numero: true, name: true, city: true } } } });
    const lignes = ds.map((d) => {
      const j = d.dateDebutPrevue ? versJour(d.dateDebutPrevue) : null;
      return { titre: nomProjet(d.project), sous: d.project.city ?? undefined, valeur: j ? jourCourt(j) : "à fixer", ton: (j && ecartJours(auj, j) < 5 ? "attention" : "neutre") as Ton, lien: `/projets/${d.projectId}` };
    });
    return rendre(t, { lignes, max: nbLignes(o, t), vide: "Toutes les dates sont confirmées.", lien: "/projets", libelle: "à confirmer", ton: "attention" });
  },
};

// ── Argent des projets (rôles des finances) ──────────────────────────────────────────────────────────────────────
const avenants: DefinitionWidget = {
  ...base, id: "projets.avenants-a-signer", titre: "Avenants en attente de signature", icone: "FileSignature", roles: LECTURE, tailles: ["petit", "moyen", "grand"], options: [OPT_LIGNES], fraicheurS: 900,
  description: "Les avenants envoyés au client et pas encore signés. Montants pour la direction et la comptabilité seulement.",
  charger: async (ctx, o, t) => {
    const auj = jourQuebec(ctx.maintenant);
    const where: Prisma.ChangeOrderWhereInput = { status: "ENVOYE", project: { archivedAt: null, ...projetsVisibles(ctx) } };
    const max = nbLignes(o, t);
    const [total, cos] = await Promise.all([
      ctx.db.changeOrder.count({ where }),
      ctx.db.changeOrder.findMany({ where, orderBy: { envoyeLe: "asc" }, take: max, select: { numero: true, description: true, montant: true, envoyeLe: true, projectId: true, project: { select: { numero: true, name: true } } } }),
    ]);
    const lignes = cos.map((c) => ({ titre: `${c.numero} · ${c.description}`.slice(0, 90), sous: nomProjet(c.project), valeur: voitArgent(ctx) ? argent(Number(c.montant)) : c.envoyeLe ? `${ecartJours(jourQuebec(c.envoyeLe), auj)} j` : undefined, lien: `/projets/${c.projectId}` }));
    return rendre(t, { lignes, total, max, vide: "Aucun avenant en attente.", lien: "/projets", libelle: "à signer" });
  },
};

const depots: DefinitionWidget = {
  ...base, id: "projets.depots-a-recevoir", titre: "Dépôts à recevoir", icone: "Banknote", roles: FINANCE, fonction: "demarrage_projet", tailles: ["petit", "moyen", "grand"], options: [OPT_LIGNES], fraicheurS: 900,
  description: "Les dépôts des projets signés pas encore reçus, avec le montant et depuis quand.",
  charger: async (ctx, o, t) => {
    const auj = jourQuebec(ctx.maintenant);
    const ds = await ctx.db.projectStart.findMany({ where: { acompteMontant: { not: null }, acompteRecuLe: null, project: { status: { notIn: FERMES }, archivedAt: null } }, orderBy: { dateSignature: "asc" }, take: 40, select: { projectId: true, acompteMontant: true, dateSignature: true, project: { select: { numero: true, name: true } } } });
    const lignes = ds.map((d) => {
      const n = d.dateSignature ? ecartJours(versJour(d.dateSignature), auj) : null;
      return { titre: nomProjet(d.project), sous: n != null ? `signé il y a ${pluriel(n, "jour")}` : undefined, valeur: argent(Number(d.acompteMontant)), ton: (n != null && n > 5 ? "alerte" : n != null && n > 3 ? "attention" : "neutre") as Ton, lien: `/projets/${d.projectId}` };
    });
    if (t === "petit" && ds.length) return { genre: "chiffre", valeur: argent(ds.reduce((s, d) => s + Number(d.acompteMontant), 0)), libelle: `${pluriel(ds.length, "dépôt")} à recevoir`, lien: "/projets", ton: "attention" };
    return rendre(t, { lignes, max: nbLignes(o, t), vide: "Aucun dépôt en attente.", lien: "/projets", libelle: "dépôts" });
  },
};

const aFacturer: DefinitionWidget = {
  ...base, id: "projets.a-facturer", titre: "Projets terminés à facturer", icone: "Receipt", roles: FINANCE, tailles: ["petit", "moyen", "grand"], options: [OPT_LIGNES], fraicheurS: 1800,
  description: "Les projets terminés qui ne sont pas encore entièrement facturés.",
  charger: async (ctx, o, t) => {
    const ps = await ctx.db.project.findMany({ where: { status: "TERMINE", paye: false, archivedAt: null }, orderBy: { termineLe: "asc" }, take: 40, select: { ...SELECT_P, termineLe: true } });
    if (!ps.length) return { genre: "vide", message: "Rien à facturer.", lien: "/projets" };
    const { etatsProjets } = await import("@/lib/projects/tableau");
    const etats = await etatsProjets(ps.map((p) => p.id), ctx.maintenant);
    const lignes = ps.filter((p) => etats.get(p.id)?.etape === "A_FACTURER").map((p) => ({ titre: nomProjet(p), valeur: p.termineLe ? `fini ${jourCourt(jourQuebec(p.termineLe))}` : undefined, ton: "attention" as const, lien: `/projets/${p.id}` }));
    return rendre(t, { lignes, max: nbLignes(o, t), vide: "Rien à facturer.", lien: "/projets", libelle: "à facturer", ton: "attention" });
  },
};

// ── Après-vente (bureau) ─────────────────────────────────────────────────────────────────────────────────────────
const service: DefinitionWidget = {
  ...base, id: "projets.service-ouvert", titre: "Demandes de service ouvertes", icone: "LifeBuoy", roles: BUREAU, tailles: ["petit", "moyen", "grand"], options: [OPT_LIGNES], fraicheurS: 600,
  description: "Les appels de service après les travaux pas encore réglés (nouveaux ou visite planifiée).",
  charger: async (ctx, o, t) => {
    const where: Prisma.DemandeServiceWhereInput = { statut: { in: ["NOUVELLE", "PLANIFIEE"] } };
    const max = nbLignes(o, t);
    const [total, ds] = await Promise.all([
      ctx.db.demandeService.count({ where }),
      ctx.db.demandeService.findMany({ where, orderBy: { createdAt: "asc" }, take: max, select: { numero: true, titre: true, statut: true, garantie: true, visiteLe: true, client: { select: { name: true, city: true } } } }),
    ]);
    const lignes = ds.map((d) => ({
      titre: `${d.numero} · ${d.titre}`.slice(0, 90),
      sous: [prenom(d.client.name), d.client.city, d.garantie === "SOUS_GARANTIE" ? "sous garantie" : null].filter(Boolean).join(" · "),
      valeur: d.statut === "PLANIFIEE" && d.visiteLe ? `visite ${jourCourt(jourQuebec(d.visiteLe))}` : "nouvelle", ton: (d.statut === "NOUVELLE" ? "attention" : "neutre") as Ton, lien: "/service",
    }));
    return rendre(t, { lignes, total, max, vide: "Aucune demande de service ouverte.", lien: "/service", libelle: "demandes ouvertes" });
  },
};

const garanties: DefinitionWidget = {
  ...base, id: "projets.garanties-expirent", titre: "Garanties qui expirent bientôt", icone: "ShieldAlert", roles: BUREAU, tailles: ["petit", "moyen", "grand"], fraicheurS: 3600,
  description: "Les garanties en vigueur qui se terminent bientôt (à titre d'information : aucune relance n'est faite au client).",
  options: [{ cle: "jours", libelle: "Dans les prochains jours", type: "nombre", defaut: 60, min: 7, max: 365 }, OPT_LIGNES],
  charger: async (ctx, o, t) => {
    const { garantiesQuiExpirent } = await import("@/lib/service/rappels");
    const gs = await garantiesQuiExpirent(nombreOpt(o, "jours", 60, 7, 365), ctx.maintenant);
    const lignes = gs.map((g) => ({ titre: g.ligne, sous: g.projet ?? g.numero ?? undefined, valeur: `${g.joursRestants} j`, ton: (g.joursRestants <= 14 ? "attention" : "neutre") as Ton, lien: "/service" }));
    return rendre(t, { lignes, max: nbLignes(o, t), vide: "Aucune garantie n'expire bientôt.", lien: "/service", libelle: "expirent bientôt" });
  },
};

// ── Raccourcis ───────────────────────────────────────────────────────────────────────────────────────────────────
const raccourcis: DefinitionWidget = {
  ...base, id: "projets.raccourcis", titre: "Raccourcis projets", icone: "LayoutGrid", roles: TOUS, tailles: ["petit", "moyen"], fraicheurS: 86_400,
  description: "Les pages des projets et du chantier en un geste.",
  charger: async (ctx) => {
    const r = ctx.utilisateur.role;
    if (r === "FIELD") return { genre: "actions", boutons: [{ libelle: "Ma journée", lien: "/m/jour", icone: "Sun" }, { libelle: "Rapport", lien: "/m/rapport", icone: "ClipboardCheck" }, { libelle: "Déficiences", lien: "/m/deficiences", icone: "Wrench" }, { libelle: "Achats", lien: "/m/achats", icone: "ShoppingCart" }] };
    if (r === "CHARGE_PROJET") return { genre: "actions", boutons: [{ libelle: "Mes projets", lien: "/projets", icone: "HardHat" }, { libelle: "Rapport", lien: "/m/rapport", icone: "ClipboardCheck" }, { libelle: "Déficiences", lien: "/m/deficiences", icone: "Wrench" }, { libelle: "Achats", lien: "/m/achats", icone: "ShoppingCart" }] };
    if (r === "COMPTABLE") return { genre: "actions", boutons: [{ libelle: "Projets", lien: "/projets", icone: "HardHat" }, { libelle: "En rouge", lien: LIEN_PROJETS_ROUGES, icone: "Siren" }] };
    return { genre: "actions", boutons: [{ libelle: "Projets", lien: "/projets", icone: "HardHat" }, { libelle: "Planification", lien: "/planification", icone: "CalendarRange" }, { libelle: "Tâches", lien: "/taches", icone: "ListChecks" }, { libelle: "Après-vente", lien: "/service", icone: "LifeBuoy" }, { libelle: "En rouge", lien: LIEN_PROJETS_ROUGES, icone: "Siren" }] };
  },
};

export const WIDGETS_PROJETS: DefinitionWidget[] = [
  enRouge, santeRepartition, enCours,
  projetsDeLaSemaine("dateDebut", "projets.debut-semaine", "Projets qui commencent", "Les projets dont le début est prévu cette semaine (ou la prochaine).", "PlayCircle", "Aucun projet ne commence."),
  projetsDeLaSemaine("dateFin", "projets.fin-semaine", "Projets qui finissent", "Les projets dont la fin est prévue cette semaine (ou la prochaine).", "Flag", "Aucun projet ne finit."),
  enAttente, parStatut, epingle, margeEpingle,
  tachesEnRetard, tachesDuJour, jalons, aFaireEnRetard, demarrage, avisAFaire,
  achats("A_ACHETER", "projets.achats-a-commander", "Achats à commander", "Les articles des listes d'achat encore à commander, les plus pressés d'abord. Aucun prix.", "ShoppingCart", "Rien à commander."),
  achats("COMMANDE", "projets.materiel-a-recevoir", "Matériel à recevoir", "Les articles commandés pas encore reçus, avec la date où il les faut. Aucun prix.", "PackageCheck", "Rien en attente de livraison."),
  bonsOuverts, deficiences, photosDuJour, rapports, heuresSemaine, sousTraitants, sansTache, datesAConfirmer,
  avenants, depots, aFacturer, service, garanties, raccourcis,
];
