/**
 * Widgets (vague 18) — catalogue TERRAIN : la journée de l'employé de chantier sur son téléphone (FIELD, CHARGE_PROJET,
 * et le bureau quand ça a du sens) + quelques widgets d'ÉQUIPE.
 *
 * Règles propres au terrain : un employé ne voit que SES heures, SES tâches et SES chantiers (tâches du Gantt qui lui sont
 * assignées, par son compte ou par sa fiche d'employé `ctx.utilisateur.resourceId` ; un chargé de projet voit aussi les
 * projets dont il est responsable) ; JAMAIS de prix, de coût ni de montant ; jamais le téléphone ni le courriel d'un client.
 * Lecture seule : le pointage, le rapport, les reçus se font dans leurs écrans existants (liens).
 */
import type { Prisma, Role, SstType, VehicleMaintenanceType } from "@prisma/client";
import type { CtxWidget, DefinitionWidget, DonneesWidget, LigneWidget, TailleWidget } from "../types";
import { aujourdhuiQuebec, debutJourQuebec, decalerJour, finJourQuebec, lundiDe, partiesQuebec } from "@/lib/fuseau-quebec";
import { jourEcheance } from "@/lib/jour-echeance";
import { lireARetenir } from "@/lib/projects/a-retenir";
import { occurrences } from "@/lib/agenda/recurrence";
import { niveauVisibilite } from "@/lib/agenda/visibilite";
import { typeAgenda } from "@/lib/agenda/types";
import { TYPE_ENTRETIEN_LABEL, nomVehicule } from "@/lib/flotte/libelles";

// ── Aides (propres au catalogue terrain) ─────────────────────────────────────────────────────────────────────────────

type Options = Record<string, string | number | boolean>;
type Jour = string;

const TERRAIN: Role[] = ["FIELD", "CHARGE_PROJET", "SUPERADMIN", "ADMIN", "OFFICE"];
const BUREAU: Role[] = ["SUPERADMIN", "ADMIN", "OFFICE", "CHARGE_PROJET"];
const DEUX: TailleWidget[] = ["petit", "moyen"];
const LISTE: TailleWidget[] = ["moyen", "grand"];
const TOUTES: TailleWidget[] = ["petit", "moyen", "grand"];

const ACTIF = { status: { in: ["PLANIFIE", "EN_COURS"] as ("PLANIFIE" | "EN_COURS")[] }, archivedAt: null };

/** Date d'un jour du Gantt (tâches enregistrées à minuit UTC, comme lib/projects/calendrier.versDate). */
const dateJour = (j: Jour) => new Date(`${j}T00:00:00.000Z`);
const jourDate = (d: Date) => d.toISOString().slice(0, 10);
export const aujourdhui = (ctx: CtxWidget): Jour => aujourdhuiQuebec(ctx.maintenant);

/** « 7 h 05 », heure de Québec. */
export function heureQc(d: Date): string {
  const p = partiesQuebec(d);
  return `${p.heure} h ${String(p.minute).padStart(2, "0")}`;
}
/** « 07:00 » (heure d'arrivée du projet) → « 7 h 00 ». */
const heureArrivee = (h: string) => h.replace(/^0(\d)/, "$1").replace(":", " h ");
/** « lun. 22 déc. » d'un jour AAAA-MM-JJ. */
export const jourCourt = (j: Jour) => new Date(`${j}T12:00:00Z`).toLocaleDateString("fr-CA", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
/** « 7,5 h ». */
export const fmtH = (h: number) => `${String(Math.round(h * 10) / 10).replace(".", ",")} h`;
const prenom = (nom: string | null | undefined) => (nom ?? "").trim().split(/\s+/)[0] || "?";
const court = (t: string, max = 80) => (t.length > max ? `${t.slice(0, max - 1)}…` : t);
/** Un texte qui parle d'argent ne sort jamais dans un widget terrain. */
const contientMontant = (t: string) => /\d\s*\$|\$\s*\d|\d+\s*(?:dollars?|piastres?)\b/i.test(t);

const nombre = (o: Options, cle: string, def: number, min: number, max: number) => {
  const v = Number(o[cle]);
  return Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : def;
};
const choix = (o: Options, cle: string, def: string) => (typeof o[cle] === "string" && o[cle] ? (o[cle] as string) : def);
const bascule = (o: Options, cle: string, def: boolean) => (typeof o[cle] === "boolean" ? (o[cle] as boolean) : def);
/** Lignes montrées : 3 / 6 / 12 selon la taille, et jamais plus que l'option « lignes ». */
const maxLignes = (t: TailleWidget, o: Options) => Math.min(t === "petit" ? 3 : t === "moyen" ? 6 : 12, nombre(o, "lignes", 12, 1, 12));
const liste = (lignes: LigneWidget[], t: TailleWidget, o: Options, lien?: string): DonneesWidget => {
  const n = maxLignes(t, o);
  return { genre: "liste", lignes: lignes.slice(0, n), lien, plus: lignes.length > n ? lignes.length - n : undefined };
};
const vide = (message: string, lien?: string): DonneesWidget => ({ genre: "vide", message, lien });
const SANS_FICHE = "Ton compte n'est pas relié à une fiche d'employé (le bureau la relie dans Équipe).";

const OPT_LIGNES = { cle: "lignes", libelle: "Nombre de lignes au plus", type: "nombre", defaut: 6, min: 1, max: 12 } as const;

/** Tâches du Gantt qui sont « à moi » : mon compte, ma fiche d'employé, ou (chargé de projet) mes projets. */
export function filtreMoi(ctx: CtxWidget): Prisma.ScheduleTaskWhereInput {
  const ou: Prisma.ScheduleTaskWhereInput[] = [{ assignedToUserId: ctx.utilisateur.id }];
  if (ctx.utilisateur.resourceId) ou.push({ assignments: { some: { resourceId: ctx.utilisateur.resourceId } } });
  if (ctx.utilisateur.role === "CHARGE_PROJET") ou.push({ project: { responsableId: ctx.utilisateur.id } });
  return { OR: ou };
}

/** Mes tâches (non jalons, non terminées) qui touchent [du, au], projets actifs. Une requête. */
async function mesTaches(ctx: CtxWidget, du: Jour, au: Jour) {
  return ctx.db.scheduleTask.findMany({
    where: { isMilestone: false, termineeLe: null, dateDebut: { lte: dateJour(au) }, dateFin: { gte: dateJour(du) }, project: ACTIF, ...filtreMoi(ctx) },
    orderBy: [{ dateDebut: "asc" }, { ordre: "asc" }],
    take: 60,
    select: { nom: true, dateDebut: true, dateFin: true, projectId: true, project: { select: { id: true, name: true, address: true, city: true, heureArrivee: true } } },
  });
}
type MaTache = Awaited<ReturnType<typeof mesTaches>>[number];

interface Chantier { id: string; nom: string; adresse: string | null; ville: string | null; heure: string; taches: string[] }
export function chantiersDe(taches: Pick<MaTache, "nom" | "project">[]): Chantier[] {
  const m = new Map<string, Chantier>();
  for (const t of taches) {
    const p = t.project;
    const c = m.get(p.id) ?? { id: p.id, nom: p.name, adresse: [p.address, p.city].filter(Boolean).join(", ") || null, ville: p.city, heure: p.heureArrivee, taches: [] };
    if (!c.taches.includes(t.nom)) c.taches.push(t.nom);
    m.set(p.id, c);
  }
  return [...m.values()];
}
const touche = (t: { dateDebut: Date; dateFin: Date }, j: Jour) => jourDate(t.dateDebut) <= j && jourDate(t.dateFin) >= j;

/** Identifiants de mes chantiers sur [du, au]. */
async function mesProjets(ctx: CtxWidget, du: Jour, au: Jour): Promise<string[]> {
  return [...new Set((await mesTaches(ctx, du, au)).map((t) => t.projectId))];
}

/** Heures d'entrées de pointage (fermée : heures calculées sinon durée ; ouverte : jusqu'à maintenant). */
export function heuresDe(entrees: { clockIn: Date; clockOut: Date | null; heuresTravaillees: unknown }[], maintenant: Date): number {
  let h = 0;
  for (const e of entrees) {
    const calc = e.heuresTravaillees == null ? null : Number(e.heuresTravaillees);
    if (e.clockOut) h += calc != null && Number.isFinite(calc) ? calc : Math.max(0, (e.clockOut.getTime() - e.clockIn.getTime()) / 3_600_000);
    else h += Math.max(0, (maintenant.getTime() - e.clockIn.getTime()) / 3_600_000);
  }
  return Math.round(h * 100) / 100;
}
async function mesEntrees(ctx: CtxWidget, de: Date, a: Date) {
  return ctx.db.timeClockEntry.findMany({
    where: { resourceId: ctx.utilisateur.resourceId as string, clockIn: { gte: de, lt: a } },
    orderBy: { clockIn: "asc" },
    take: 200,
    select: { clockIn: true, clockOut: true, heuresTravaillees: true },
  });
}

/** Une journée (aujourd'hui, demain) : mes chantiers, l'heure d'arrivée, l'adresse du chantier et mes tâches. */
async function journee(ctx: CtxWidget, j: Jour, o: Options, t: TailleWidget, rien: string): Promise<DonneesWidget> {
  const lien = j === aujourdhui(ctx) ? "/m/jour" : `/m/jour?d=${j}`;
  const chantiers = chantiersDe(await mesTaches(ctx, j, j));
  if (!chantiers.length) return vide(rien, lien);
  const adresse = bascule(o, "adresse", true);
  if (t === "petit") {
    const c = chantiers[0];
    return { genre: "texte", texte: `${c.nom} · arrivée ${heureArrivee(c.heure)}`, sous: [adresse ? c.adresse : c.ville, chantiers.length > 1 ? `+${chantiers.length - 1} autre(s) chantier(s)` : null].filter(Boolean).join(" · ") || undefined, lien };
  }
  const nbTaches = t === "grand" ? 6 : 3;
  return liste(
    chantiers.map((c) => ({
      titre: c.nom,
      sous: [adresse ? c.adresse : c.ville, c.taches.slice(0, nbTaches).join(" ; ")].filter(Boolean).join(" — ") || undefined,
      valeur: heureArrivee(c.heure),
      lien: `/m/rapport/${c.id}`,
    })),
    t, o, lien,
  );
}

/** Le camion dont je suis le conducteur habituel (Vehicle.conducteurHabituelId = ma fiche d'employé). */
async function monCamion(ctx: CtxWidget) {
  if (!ctx.utilisateur.resourceId) return null;
  return ctx.db.vehicle.findFirst({
    where: { conducteurHabituelId: ctx.utilisateur.resourceId, actif: true, statut: "ACTIF" },
    select: { id: true, nom: true, numeroUnite: true, odometre: true },
  });
}
/** Prochains entretiens inscrits (dernier entretien de chaque type qui donne une date ou un km), le plus pressé d'abord. */
export function prochainsEntretiens(
  entretiens: { type: VehicleMaintenanceType; date: Date; prochaineDate: Date | null; prochainKm: number | null }[],
  odometre: number | null,
  jour: Jour,
): { type: VehicleMaintenanceType; libelle: string; quand: string; du: boolean; tri: string }[] {
  const vus = new Set<string>();
  const out: { type: VehicleMaintenanceType; libelle: string; quand: string; du: boolean; tri: string }[] = [];
  for (const e of [...entretiens].sort((a, b) => b.date.getTime() - a.date.getTime())) {
    if (vus.has(e.type)) continue;
    vus.add(e.type);
    if (!e.prochaineDate && e.prochainKm == null) continue;
    const j = e.prochaineDate ? jourDate(e.prochaineDate) : null;
    const du = (j != null && j <= jour) || (e.prochainKm != null && odometre != null && odometre >= e.prochainKm);
    const quand = [j ? jourCourt(j) : null, e.prochainKm != null ? `${e.prochainKm.toLocaleString("fr-CA")} km` : null].filter(Boolean).join(" ou ");
    out.push({ type: e.type, libelle: TYPE_ENTRETIEN_LABEL[e.type] ?? e.type, quand, du, tri: du ? "0" : j ?? "9" });
  }
  return out.sort((a, b) => a.tri.localeCompare(b.tri));
}
async function entretiensDe(ctx: CtxWidget, vehicleId: string) {
  return ctx.db.vehicleMaintenance.findMany({
    where: { vehicleId },
    orderBy: { date: "desc" },
    take: 30,
    select: { type: true, date: true, prochaineDate: true, prochainKm: true },
  });
}

const STATUT_AVENANT: Record<string, string> = { BROUILLON: "à chiffrer", ENVOYE: "chez le client", ACCEPTE: "accepté", REFUSE: "refusé" };
const STATUT_RECU: Record<string, { texte: string; ton: LigneWidget["ton"] }> = {
  A_LIRE: { texte: "en lecture", ton: "neutre" },
  LU: { texte: "au bureau", ton: "neutre" },
  ENREGISTRE: { texte: "classé", ton: "bon" },
  REJETE: { texte: "refusé", ton: "alerte" },
  ERREUR: { texte: "à revoir", ton: "attention" },
};

// ── Catalogue ────────────────────────────────────────────────────────────────────────────────────────────────────────

export const WIDGETS_TERRAIN: DefinitionWidget[] = [
  {
    id: "terrain.ma-journee",
    titre: "Ma journée",
    description: "Où je vais aujourd'hui : chantier, heure d'arrivée, adresse et mes tâches du jour.",
    categorie: "terrain", icone: "MapPin", roles: TERRAIN, fonction: "projets", tailles: TOUTES, fraicheurS: 300,
    options: [{ cle: "adresse", libelle: "Montrer l'adresse du chantier", type: "bascule", defaut: true }, OPT_LIGNES],
    charger: (ctx, o, t) => journee(ctx, aujourdhui(ctx), o, t, "Rien à ton nom aujourd'hui."),
  },
  {
    id: "terrain.programme-demain",
    titre: "Mon programme de demain",
    description: "Mes chantiers et mes tâches de demain, avec l'heure d'arrivée.",
    categorie: "terrain", icone: "CalendarClock", roles: TERRAIN, fonction: "projets", tailles: TOUTES, fraicheurS: 900,
    options: [{ cle: "adresse", libelle: "Montrer l'adresse du chantier", type: "bascule", defaut: true }, OPT_LIGNES],
    charger: (ctx, o, t) => journee(ctx, decalerJour(aujourdhui(ctx), 1), o, t, "Rien à ton nom demain pour l'instant."),
  },
  {
    id: "terrain.pointage",
    titre: "Mon pointage",
    description: "Suis-je pointé, depuis quand et sur quel chantier. Le pointage se fait dans l'écran Pointage.",
    categorie: "terrain", icone: "Clock", roles: TERRAIN, fonction: "pointage", tailles: DEUX, fraicheurS: 60,
    charger: async (ctx) => {
      if (!ctx.utilisateur.resourceId) return vide(SANS_FICHE, "/pointage");
      const e = await ctx.db.timeClockEntry.findFirst({
        where: { resourceId: ctx.utilisateur.resourceId, clockOut: null },
        orderBy: { clockIn: "desc" },
        select: { clockIn: true, project: { select: { name: true } }, breaks: { where: { fin: null }, select: { debut: true }, take: 1 } },
      });
      if (!e) return { genre: "chiffre", valeur: "Pas pointé", libelle: "Touche pour pointer", ton: "neutre", lien: "/pointage" };
      const ms = Math.max(0, ctx.maintenant.getTime() - e.clockIn.getTime());
      const duree = `${Math.floor(ms / 3_600_000)} h ${String(Math.floor((ms % 3_600_000) / 60_000)).padStart(2, "0")}`;
      const jour = aujourdhuiQuebec(e.clockIn);
      const depuis = jour === aujourdhui(ctx) ? heureQc(e.clockIn) : `${jourCourt(jour)} ${heureQc(e.clockIn)}`;
      return {
        genre: "chiffre",
        valeur: e.breaks.length ? "En pause" : "Pointé",
        libelle: `depuis ${depuis} (${duree})`,
        sous: e.project?.name ?? undefined,
        // Un quart ouvert depuis un autre jour = oubli probable de pointer la sortie.
        ton: jour === aujourdhui(ctx) ? "bon" : "attention",
        lien: "/pointage",
      };
    },
  },
  {
    id: "terrain.mes-heures-jour",
    titre: "Mes heures aujourd'hui",
    description: "Le total de mes heures pointées aujourd'hui (quart en cours compris).",
    categorie: "terrain", icone: "Timer", roles: TERRAIN, fonction: "pointage", tailles: ["petit"], fraicheurS: 300,
    charger: async (ctx) => {
      if (!ctx.utilisateur.resourceId) return vide(SANS_FICHE, "/pointage");
      const j = aujourdhui(ctx);
      const e = await mesEntrees(ctx, debutJourQuebec(j), finJourQuebec(j));
      return { genre: "chiffre", valeur: fmtH(heuresDe(e, ctx.maintenant)), libelle: "aujourd'hui", sous: e.some((x) => !x.clockOut) ? "quart en cours" : undefined, lien: "/pointage" };
    },
  },
  {
    id: "terrain.mes-heures-semaine",
    titre: "Mes heures de la semaine",
    description: "Mes heures pointées depuis lundi, par rapport à ma cible (40 h par défaut).",
    categorie: "terrain", icone: "Gauge", roles: TERRAIN, fonction: "pointage", tailles: DEUX, fraicheurS: 300,
    options: [{ cle: "cible", libelle: "Cible de la semaine (heures)", type: "nombre", defaut: 40, min: 1, max: 80 }],
    charger: async (ctx, o) => {
      if (!ctx.utilisateur.resourceId) return vide(SANS_FICHE, "/pointage");
      const lundi = lundiDe(aujourdhui(ctx));
      const h = heuresDe(await mesEntrees(ctx, debutJourQuebec(lundi), debutJourQuebec(decalerJour(lundi, 7))), ctx.maintenant);
      const cible = nombre(o, "cible", 40, 1, 80);
      const supp = Math.max(0, h - 40);
      return {
        genre: "progression", valeur: Math.round(h * 10) / 10, cible, libelle: "Mes heures cette semaine",
        texte: `${fmtH(h)} sur ${cible} h${supp > 0 ? ` (dont ${fmtH(supp)} au-delà de 40 h)` : ""}`,
        ton: supp > 0 ? "attention" : h >= cible ? "bon" : "neutre", lien: "/pointage",
      };
    },
  },
  {
    id: "terrain.mes-heures-jours",
    titre: "Mes heures jour par jour",
    description: "Mes heures pointées de chacun des derniers jours.",
    categorie: "terrain", icone: "BarChart3", roles: TERRAIN, fonction: "pointage", tailles: LISTE, fraicheurS: 900,
    options: [{ cle: "jours", libelle: "Période", type: "choix", defaut: "7", choix: [{ valeur: "7", libelle: "7 derniers jours" }, { valeur: "14", libelle: "14 derniers jours" }] }],
    charger: async (ctx, o) => {
      if (!ctx.utilisateur.resourceId) return vide(SANS_FICHE, "/pointage");
      const n = choix(o, "jours", "7") === "14" ? 14 : 7;
      const fin = aujourdhui(ctx);
      const debut = decalerJour(fin, -(n - 1));
      const entrees = await mesEntrees(ctx, debutJourQuebec(debut), finJourQuebec(fin));
      const points = Array.from({ length: n }, (_, i) => {
        const j = decalerJour(debut, i);
        return { etiquette: jourCourt(j).replace(/\s\S+$/, ""), valeur: heuresDe(entrees.filter((e) => aujourdhuiQuebec(e.clockIn) === j), ctx.maintenant) };
      });
      return { genre: "serie", points, libelle: `Mes heures, ${n} derniers jours`, total: fmtH(points.reduce((s, p) => s + p.valeur, 0)), lien: "/pointage" };
    },
  },
  {
    id: "terrain.mes-taches",
    titre: "Mes tâches",
    description: "Mes choses à faire (en retard comprises) et mes tâches de chantier, aujourd'hui ou cette semaine.",
    categorie: "terrain", icone: "ListChecks", roles: TERRAIN, tailles: TOUTES, fraicheurS: 120,
    options: [
      { cle: "periode", libelle: "Période", type: "choix", defaut: "jour", choix: [{ valeur: "jour", libelle: "Aujourd'hui" }, { valeur: "semaine", libelle: "Cette semaine" }] },
      { cle: "gantt", libelle: "Inclure mes tâches de chantier", type: "bascule", defaut: true },
      OPT_LIGNES,
    ],
    charger: async (ctx, o, t) => {
      const j = aujourdhui(ctx);
      const fin = choix(o, "periode", "jour") === "semaine" ? decalerJour(lundiDe(j), 6) : j;
      const uid = ctx.utilisateur.id;
      const [todos, gantt] = await Promise.all([
        ctx.db.todo.findMany({
          where: { statut: { not: "FAIT" }, echeance: { lte: finJourQuebec(fin) }, OR: [{ assignedToId: uid }, { assignations: { some: { userId: uid } } }] },
          orderBy: { echeance: "asc" },
          take: 30,
          select: { id: true, titre: true, echeance: true, priorite: true, project: { select: { name: true } } },
        }),
        bascule(o, "gantt", true) ? mesTaches(ctx, j, fin) : Promise.resolve([] as MaTache[]),
      ]);
      const lignes: LigneWidget[] = [];
      for (const td of todos) {
        const je = td.echeance ? jourEcheance(td.echeance) : null;
        if (!je || je > fin) continue;
        lignes.push({
          titre: td.titre, sous: td.project?.name ?? undefined,
          valeur: je < j ? "en retard" : je === j ? "aujourd'hui" : jourCourt(je),
          ton: je < j ? "alerte" : td.priorite === "HAUTE" ? "attention" : "neutre", lien: "/taches",
        });
      }
      for (const g of gantt) lignes.push({ titre: g.nom, sous: g.project.name, valeur: touche(g, j) ? "chantier" : jourCourt(jourDate(g.dateDebut)), lien: "/m/jour" });
      if (!lignes.length) return vide(fin === j ? "Rien à faire aujourd'hui. Bonne journée !" : "Rien à faire cette semaine.", "/taches");
      if (t === "petit") return { genre: "chiffre", valeur: String(lignes.length), libelle: fin === j ? "à faire aujourd'hui" : "à faire cette semaine", ton: lignes.some((l) => l.ton === "alerte") ? "alerte" : "neutre", lien: "/taches" };
      return liste(lignes, t, o, "/taches");
    },
  },
  {
    id: "terrain.prochain-chantier",
    titre: "Mon prochain chantier",
    description: "Le prochain chantier où je suis attendu après aujourd'hui : jour, heure d'arrivée et ville.",
    categorie: "terrain", icone: "Truck", roles: TERRAIN, fonction: "projets", tailles: DEUX, fraicheurS: 900,
    charger: async (ctx) => {
      const j = aujourdhui(ctx);
      const t = await ctx.db.scheduleTask.findFirst({
        where: { isMilestone: false, termineeLe: null, dateDebut: { gt: dateJour(j) }, project: ACTIF, ...filtreMoi(ctx) },
        orderBy: [{ dateDebut: "asc" }, { ordre: "asc" }],
        select: { nom: true, dateDebut: true, project: { select: { name: true, city: true, heureArrivee: true } } },
      });
      if (!t) return vide("Aucun chantier à venir à ton nom pour l'instant.", "/m/jour");
      const jd = jourDate(t.dateDebut);
      return { genre: "texte", texte: `${jourCourt(jd)} · ${t.project.name}`, sous: [`arrivée ${heureArrivee(t.project.heureArrivee)}`, t.project.city, t.nom].filter(Boolean).join(" · "), lien: `/m/jour?d=${jd}` };
    },
  },
  {
    id: "terrain.ma-semaine",
    titre: "Ma semaine",
    description: "Mes chantiers jour par jour, de lundi à dimanche.",
    categorie: "terrain", icone: "CalendarDays", roles: TERRAIN, fonction: "projets", tailles: LISTE, fraicheurS: 900,
    options: [{ cle: "videz", libelle: "Montrer les jours sans chantier", type: "bascule", defaut: false }],
    charger: async (ctx, o, t) => {
      const j = aujourdhui(ctx);
      const lundi = lundiDe(j);
      const taches = await mesTaches(ctx, lundi, decalerJour(lundi, 6));
      const lignes: LigneWidget[] = [];
      for (let i = 0; i < 7; i++) {
        const d = decalerJour(lundi, i);
        const noms = chantiersDe(taches.filter((x) => touche(x, d))).map((c) => c.nom);
        if (!noms.length && !bascule(o, "videz", false)) continue;
        lignes.push({ titre: jourCourt(d), sous: noms.join(" · ") || "Rien de prévu", valeur: d === j ? "aujourd'hui" : undefined, ton: d === j ? "bon" : "neutre", lien: `/m/jour?d=${d}` });
      }
      if (!lignes.length) return vide("Aucun chantier à ton nom cette semaine.", "/m/jour");
      return { genre: "liste", lignes: lignes.slice(0, t === "grand" ? 7 : 5), lien: "/m/jour" };
    },
  },
  {
    id: "terrain.mes-chantiers",
    titre: "Mes chantiers",
    description: "Les chantiers où je travaille en ce moment ou bientôt.",
    categorie: "terrain", icone: "HardHat", roles: TERRAIN, fonction: "projets", tailles: TOUTES, fraicheurS: 900,
    options: [{ cle: "jours", libelle: "Jours à venir", type: "nombre", defaut: 30, min: 1, max: 90 }, OPT_LIGNES],
    charger: async (ctx, o, t) => {
      const j = aujourdhui(ctx);
      const taches = await mesTaches(ctx, j, decalerJour(j, nombre(o, "jours", 30, 1, 90)));
      if (!taches.length) return vide("Aucun chantier à ton nom pour l'instant.", "/projets");
      const premier = new Map<string, string>();
      for (const x of taches) if (!premier.has(x.projectId)) premier.set(x.projectId, jourDate(x.dateDebut) <= j ? "en cours" : jourCourt(jourDate(x.dateDebut)));
      const chantiers = chantiersDe(taches);
      if (t === "petit") return { genre: "chiffre", valeur: String(chantiers.length), libelle: chantiers.length > 1 ? "chantiers" : "chantier", lien: "/projets" };
      return liste(chantiers.map((c) => ({ titre: c.nom, sous: c.ville ?? undefined, valeur: premier.get(c.id), ton: premier.get(c.id) === "en cours" ? "bon" : "neutre", lien: `/projets/${c.id}` })), t, o, "/projets");
    },
  },
  {
    id: "terrain.taches-du-chantier",
    titre: "Tâches du chantier aujourd'hui",
    description: "Tout ce qui se fait aujourd'hui sur mes chantiers (toute l'équipe), avec l'avancement.",
    categorie: "terrain", icone: "ClipboardList", roles: TERRAIN, fonction: "projets", tailles: LISTE, fraicheurS: 300,
    options: [OPT_LIGNES],
    charger: async (ctx, o, t) => {
      const j = aujourdhui(ctx);
      const ids = await mesProjets(ctx, j, j);
      if (!ids.length) return vide("Aucun chantier à ton nom aujourd'hui.", "/m/jour");
      const taches = await ctx.db.scheduleTask.findMany({
        where: { projectId: { in: ids }, isMilestone: false, dateDebut: { lte: dateJour(j) }, dateFin: { gte: dateJour(j) } },
        orderBy: [{ projectId: "asc" }, { ordre: "asc" }],
        take: 30,
        select: { nom: true, progression: true, termineeLe: true, project: { select: { name: true } }, assignedToUser: { select: { name: true } } },
      });
      if (!taches.length) return vide("Aucune tâche prévue aujourd'hui sur tes chantiers.", "/m/jour");
      return liste(taches.map((x) => ({
        titre: x.nom,
        sous: [x.project.name, x.assignedToUser ? prenom(x.assignedToUser.name) : null].filter(Boolean).join(" · "),
        valeur: x.termineeLe ? "terminée" : `${x.progression} %`,
        ton: x.termineeLe || x.progression >= 100 ? "bon" : "neutre",
      })), t, o, "/m/jour");
    },
  },
  {
    id: "terrain.liste-achat",
    titre: "Matériel à ramasser",
    description: "La liste d'achat de mes chantiers : ce qui est à ramasser (ou à acheter) bientôt. Aucun prix.",
    categorie: "terrain", icone: "ShoppingCart", roles: TERRAIN, fonction: "demarrage_projet", tailles: LISTE, fraicheurS: 600,
    options: [
      { cle: "jours", libelle: "Requis dans les prochains jours", type: "nombre", defaut: 7, min: 1, max: 30 },
      { cle: "tous", libelle: "Tous les modes (pas seulement à ramasser)", type: "bascule", defaut: false },
      OPT_LIGNES,
    ],
    charger: async (ctx, o, t) => {
      const j = aujourdhui(ctx);
      const jusque = decalerJour(j, nombre(o, "jours", 7, 1, 30));
      const ids = await mesProjets(ctx, j, jusque);
      if (!ids.length) return vide("Aucun chantier à ton nom ces jours-ci.", "/m/jour");
      const items = await ctx.db.shoppingItem.findMany({
        where: {
          projectId: { in: ids }, statut: { in: ["A_ACHETER", "COMMANDE"] },
          ...(bascule(o, "tous", false) ? {} : { modeApprovisionnement: "RAMASSAGE" }),
          OR: [{ dateRequise: null }, { dateRequise: { lte: dateJour(jusque) } }],
        },
        orderBy: [{ dateRequise: "asc" }, { ordre: "asc" }],
        take: 30,
        select: { description: true, quantite: true, unite: true, statut: true, dateRequise: true, projectId: true, project: { select: { name: true } } },
      });
      if (!items.length) return vide("Rien à ramasser pour tes chantiers.", "/m/jour");
      return liste(items.map((x) => {
        const dr = x.dateRequise ? jourDate(x.dateRequise) : null;
        return {
          titre: x.description,
          sous: `${Number(x.quantite).toLocaleString("fr-CA")} ${x.unite} · ${x.project.name}${x.statut === "COMMANDE" ? " · commandé" : ""}`,
          valeur: dr ? (dr < j ? "en retard" : dr === j ? "aujourd'hui" : jourCourt(dr)) : undefined,
          ton: dr && dr < j ? "alerte" : "neutre",
          lien: `/m/achats/${x.projectId}`,
        };
      }), t, o);
    },
  },
  {
    id: "terrain.deficiences",
    titre: "Retouches à faire",
    description: "Les déficiences encore ouvertes : les miennes, ou toutes celles de mes chantiers.",
    categorie: "terrain", icone: "Wrench", roles: TERRAIN, fonction: "projets", tailles: TOUTES, fraicheurS: 300,
    options: [{ cle: "filtre", libelle: "Lesquelles", type: "choix", defaut: "chantiers", choix: [{ valeur: "miennes", libelle: "Celles qui me sont assignées" }, { valeur: "chantiers", libelle: "Toutes, sur mes chantiers" }] }, OPT_LIGNES],
    charger: async (ctx, o, t) => {
      const j = aujourdhui(ctx);
      const miennes = choix(o, "filtre", "chantiers") === "miennes";
      const ids = miennes ? [] : await mesProjets(ctx, decalerJour(j, -14), decalerJour(j, 14));
      if (!miennes && !ids.length) return vide("Aucun chantier à ton nom en ce moment.", "/m/jour");
      const items = await ctx.db.punchListItem.findMany({
        where: { statut: "A_FAIRE", ...(miennes ? { assignedToId: ctx.utilisateur.id } : { projectId: { in: ids } }) },
        orderBy: { createdAt: "asc" },
        take: 30,
        select: { description: true, projectId: true, assignedToId: true, project: { select: { name: true } } },
      });
      if (!items.length) return vide("Aucune retouche ouverte. Beau travail !", "/m/jour");
      if (t === "petit") return { genre: "chiffre", valeur: String(items.length), libelle: items.length > 1 ? "retouches à faire" : "retouche à faire", ton: "attention", lien: `/m/deficiences/${items[0].projectId}` };
      return liste(items.map((x) => ({ titre: court(x.description), sous: x.project.name, valeur: x.assignedToId === ctx.utilisateur.id ? "à moi" : undefined, lien: `/m/deficiences/${x.projectId}` })), t, o);
    },
  },
  {
    id: "terrain.photos-du-jour",
    titre: "Photos du jour",
    description: "Combien de photos ont été ajoutées aujourd'hui sur chacun de mes chantiers (rappel d'en prendre).",
    categorie: "terrain", icone: "Camera", roles: TERRAIN, fonction: "projets", tailles: LISTE, fraicheurS: 600,
    charger: async (ctx, o, t) => {
      const j = aujourdhui(ctx);
      const chantiers = chantiersDe(await mesTaches(ctx, j, j));
      if (!chantiers.length) return vide("Aucun chantier à ton nom aujourd'hui.", "/m/jour");
      const docs = await ctx.db.document.findMany({
        where: { projectId: { in: chantiers.map((c) => c.id) }, categorie: "PHOTO", createdAt: { gte: debutJourQuebec(j), lt: finJourQuebec(j) } },
        take: 300,
        select: { projectId: true },
      });
      return liste(chantiers.map((c) => {
        const n = docs.filter((d) => d.projectId === c.id).length;
        return { titre: c.nom, sous: n ? undefined : "Aucune photo aujourd'hui", valeur: `${n} photo${n > 1 ? "s" : ""}`, ton: n ? "bon" : "attention", lien: `/m/rapport/${c.id}` };
      }), t, o, "/m/jour");
    },
  },
  {
    id: "terrain.rapport-du-jour",
    titre: "Rapport de fin de journée",
    description: "Ai-je fait mon rapport de fin de journée sur chacun de mes chantiers d'aujourd'hui ?",
    categorie: "terrain", icone: "FileCheck", roles: TERRAIN, fonction: "projets", tailles: TOUTES, fraicheurS: 300,
    charger: async (ctx, o, t) => {
      const j = aujourdhui(ctx);
      const chantiers = chantiersDe(await mesTaches(ctx, j, j));
      if (!chantiers.length) return vide("Aucun chantier à ton nom aujourd'hui : pas de rapport à faire.", "/m/jour");
      const faits = new Set((await ctx.db.dailyLog.findMany({
        where: { projectId: { in: chantiers.map((c) => c.id) }, authorId: ctx.utilisateur.id, date: dateJour(j) },
        take: 30,
        select: { projectId: true },
      })).map((d) => d.projectId));
      const n = chantiers.filter((c) => faits.has(c.id)).length;
      const aFaire = chantiers.find((c) => !faits.has(c.id));
      if (t === "petit") return { genre: "chiffre", valeur: `${n}/${chantiers.length}`, libelle: "rapports faits aujourd'hui", ton: aFaire ? "attention" : "bon", lien: aFaire ? `/m/rapport/${aFaire.id}` : "/m/jour" };
      return liste(chantiers.map((c) => ({ titre: c.nom, valeur: faits.has(c.id) ? "fait" : "à faire", ton: faits.has(c.id) ? "bon" : "attention", lien: `/m/rapport/${c.id}` })), t, o, "/m/jour");
    },
  },
  {
    id: "terrain.imprevus",
    titre: "Imprévus signalés",
    description: "Les imprévus signalés récemment sur mes chantiers et où ils en sont (sans montant).",
    categorie: "terrain", icone: "AlertTriangle", roles: TERRAIN, fonction: "projets", tailles: LISTE, fraicheurS: 600,
    options: [
      { cle: "jours", libelle: "Depuis combien de jours", type: "nombre", defaut: 14, min: 1, max: 90 },
      { cle: "miens", libelle: "Seulement ceux que j'ai signalés", type: "bascule", defaut: false },
      OPT_LIGNES,
    ],
    charger: async (ctx, o, t) => {
      const j = aujourdhui(ctx);
      const n = nombre(o, "jours", 14, 1, 90);
      const miens = bascule(o, "miens", false);
      const ids = miens ? [] : await mesProjets(ctx, decalerJour(j, -n), decalerJour(j, 14));
      if (!miens && !ids.length) return vide("Aucun chantier à ton nom en ce moment.", "/m/jour");
      const avenants = await ctx.db.changeOrder.findMany({
        where: { createdAt: { gte: debutJourQuebec(decalerJour(j, -n)) }, ...(miens ? { creeParId: ctx.utilisateur.id } : { projectId: { in: ids } }) },
        orderBy: { createdAt: "desc" },
        take: 20,
        // JAMAIS `montant` : un widget terrain ne lit pas d'argent.
        select: { numero: true, description: true, status: true, createdAt: true, projectId: true, project: { select: { name: true } } },
      });
      if (!avenants.length) return vide(`Aucun imprévu signalé depuis ${n} jours.`, "/m/jour");
      return liste(avenants.map((a) => ({
        titre: `${a.numero} · ${court(a.description, 60)}`,
        sous: `${a.project.name} · ${jourCourt(aujourdhuiQuebec(a.createdAt))}`,
        valeur: STATUT_AVENANT[a.status] ?? a.status,
        ton: a.status === "BROUILLON" ? "attention" : a.status === "REFUSE" ? "alerte" : "neutre",
        lien: `/m/rapport/${a.projectId}`,
      })), t, o);
    },
  },
  {
    id: "terrain.a-retenir",
    titre: "À retenir sur mes chantiers",
    description: "Les points « à retenir / à surveiller » notés par le chargé de projet (les importants d'abord).",
    categorie: "terrain", icone: "Megaphone", roles: TERRAIN, fonction: "projets", tailles: LISTE, fraicheurS: 900,
    options: [{ cle: "periode", libelle: "Chantiers", type: "choix", defaut: "jour", choix: [{ valeur: "jour", libelle: "D'aujourd'hui" }, { valeur: "semaine", libelle: "De la semaine" }] }, OPT_LIGNES],
    charger: async (ctx, o, t) => {
      const j = aujourdhui(ctx);
      const ids = await mesProjets(ctx, j, choix(o, "periode", "jour") === "semaine" ? decalerJour(lundiDe(j), 6) : j);
      if (!ids.length) return vide("Aucun chantier à ton nom.", "/m/jour");
      const projets = await ctx.db.project.findMany({ where: { id: { in: ids } }, take: 20, select: { id: true, name: true, aRetenir: true } });
      const lignes = projets
        .flatMap((p) => lireARetenir(p.aRetenir).filter((pt) => !contientMontant(pt.texte)).map((pt) => ({ pt, p })))
        .sort((a, b) => Number(b.pt.important) - Number(a.pt.important) || b.pt.creeLe.localeCompare(a.pt.creeLe))
        .map(({ pt, p }) => ({ titre: court(pt.texte, 120), sous: p.name, ton: pt.important ? ("alerte" as const) : ("neutre" as const), lien: `/m/jour` }));
      if (!lignes.length) return vide("Rien de spécial à retenir sur tes chantiers.", "/m/jour");
      return liste(lignes, t, o, "/m/jour");
    },
  },
  {
    id: "terrain.jalons-semaine",
    titre: "Jalons de la semaine",
    description: "Les jalons (étapes clés) de mes chantiers cette semaine ou les semaines suivantes.",
    categorie: "terrain", icone: "Flag", roles: TERRAIN, fonction: "projets", tailles: LISTE, fraicheurS: 1800,
    options: [{ cle: "semaines", libelle: "Nombre de semaines", type: "nombre", defaut: 1, min: 1, max: 4 }, OPT_LIGNES],
    charger: async (ctx, o, t) => {
      const lundi = lundiDe(aujourdhui(ctx));
      const fin = decalerJour(lundi, 7 * nombre(o, "semaines", 1, 1, 4) - 1);
      const ids = await mesProjets(ctx, lundi, fin);
      if (!ids.length) return vide("Aucun chantier à ton nom sur cette période.", "/m/jour");
      const jalons = await ctx.db.scheduleTask.findMany({
        where: { projectId: { in: ids }, isMilestone: true, dateDebut: { gte: dateJour(lundi), lte: dateJour(fin) } },
        orderBy: { dateDebut: "asc" },
        take: 20,
        select: { nom: true, dateDebut: true, termineeLe: true, project: { select: { name: true } } },
      });
      if (!jalons.length) return vide("Aucun jalon sur cette période.", "/m/jour");
      return liste(jalons.map((x) => ({ titre: x.nom, sous: x.project.name, valeur: jourCourt(jourDate(x.dateDebut)), ton: x.termineeLe ? "bon" : "neutre" })), t, o);
    },
  },
  {
    id: "terrain.mon-camion",
    titre: "Mon camion",
    description: "La vérification de la semaine de mon camion (faite ou non) et son prochain entretien.",
    categorie: "terrain", icone: "Truck", roles: TERRAIN, fonction: "flotte", tailles: DEUX, fraicheurS: 1800,
    charger: async (ctx, _o, t) => {
      const v = await monCamion(ctx);
      if (!v) return vide("Aucun camion à ton nom (conducteur habituel).", "/m/camion");
      const j = aujourdhui(ctx);
      const [insp, entretiens] = await Promise.all([
        ctx.db.vehicleInspection.findFirst({ where: { vehicleId: v.id, semaine: lundiDe(j), genre: "HEBDO" }, orderBy: { date: "desc" }, select: { date: true, problemeSignale: true } }),
        entretiensDe(ctx, v.id),
      ]);
      const prochain = prochainsEntretiens(entretiens, v.odometre, j)[0];
      if (t === "petit") return { genre: "chiffre", valeur: insp ? "Vérifié" : "À vérifier", libelle: nomVehicule(v), sous: "vérification de la semaine", ton: !insp ? "attention" : insp.problemeSignale ? "alerte" : "bon", lien: "/m/camion" };
      const lignes: LigneWidget[] = [
        { titre: "Vérification de la semaine", valeur: insp ? (insp.problemeSignale ? "problème signalé" : "faite") : "à faire", ton: !insp ? "attention" : insp.problemeSignale ? "alerte" : "bon", lien: "/m/camion?o=verification" },
        prochain
          ? { titre: `Prochain entretien : ${prochain.libelle}`, valeur: prochain.du ? "dû" : prochain.quand, sous: prochain.du ? prochain.quand : undefined, ton: prochain.du ? "alerte" : "neutre", lien: "/m/camion?o=entretien" }
          : { titre: "Prochain entretien", valeur: "non inscrit", lien: "/m/camion?o=entretien" },
      ];
      return { genre: "liste", lignes: [{ titre: nomVehicule(v), valeur: v.odometre != null ? `${v.odometre.toLocaleString("fr-CA")} km` : undefined }, ...lignes], lien: "/m/camion" };
    },
  },
  {
    id: "terrain.camion-entretiens",
    titre: "Entretiens de mon camion",
    description: "Les prochains entretiens inscrits pour mon camion (date ou kilométrage), les dus en premier.",
    categorie: "terrain", icone: "Wrench", roles: TERRAIN, fonction: "flotte", tailles: LISTE, fraicheurS: 3600,
    charger: async (ctx, o, t) => {
      const v = await monCamion(ctx);
      if (!v) return vide("Aucun camion à ton nom (conducteur habituel).", "/m/camion");
      const p = prochainsEntretiens(await entretiensDe(ctx, v.id), v.odometre, aujourdhui(ctx));
      if (!p.length) return vide(`Aucun prochain entretien inscrit pour ${nomVehicule(v)}.`, "/m/camion?o=entretien");
      return liste(p.map((e) => ({ titre: e.libelle, sous: nomVehicule(v), valeur: e.du ? "dû" : e.quand, ton: e.du ? "alerte" : "neutre", lien: "/m/camion?o=entretien" })), t, o, "/m/camion?o=entretien");
    },
  },
  {
    id: "terrain.jours-sans-accident",
    titre: "Jours sans accident",
    description: "Le nombre de jours depuis le dernier accident inscrit au registre de santé-sécurité.",
    categorie: "terrain", icone: "ShieldCheck", roles: [...TERRAIN, "COMPTABLE"], fonction: "securite", tailles: ["petit"], fraicheurS: 3600,
    options: [{ cle: "incidents", libelle: "Compter aussi les incidents et malaises", type: "bascule", defaut: false }],
    charger: async (ctx, o) => {
      const d = await ctx.db.registreSst.findFirst({
        where: { type: { in: (bascule(o, "incidents", false) ? ["ACCIDENT", "INCIDENT", "MALAISE"] : ["ACCIDENT"]) as SstType[] } },
        orderBy: { date: "desc" },
        select: { date: true },
      });
      if (!d) return { genre: "texte", texte: "Aucun accident au registre", sous: "Continuez comme ça !", lien: "/m/sst" };
      const n = Math.max(0, Math.round((Date.parse(`${aujourdhui(ctx)}T12:00:00Z`) - Date.parse(`${aujourdhuiQuebec(d.date)}T12:00:00Z`)) / 86_400_000));
      return { genre: "chiffre", valeur: String(n), libelle: n > 1 ? "jours sans accident" : "jour sans accident", ton: n >= 30 ? "bon" : n >= 7 ? "neutre" : "attention", lien: "/m/sst" };
    },
  },
  {
    id: "terrain.urgence",
    titre: "Urgence et santé-sécurité",
    description: "Boutons rapides : en cas d'urgence, déclarer un accident ou un malaise, accident de véhicule.",
    categorie: "terrain", icone: "Siren", roles: [...TERRAIN, "COMPTABLE"], fonction: "securite", tailles: DEUX, fraicheurS: 86_400,
    charger: async () => ({
      genre: "actions",
      boutons: [
        { libelle: "En cas d'urgence", lien: "/m/urgence", icone: "Siren" },
        { libelle: "Déclarer un accident ou un malaise", lien: "/m/sst/nouveau", icone: "HeartPulse" },
        { libelle: "Accident de véhicule", lien: "/m/sst/accident/nouveau", icone: "Car" },
      ],
    }),
  },
  {
    id: "terrain.mes-recus",
    titre: "Mes reçus du mois",
    description: "Les reçus que j'ai envoyés ce mois-ci et où ils en sont (sans montant).",
    categorie: "terrain", icone: "Receipt", roles: ["FIELD", "CHARGE_PROJET"], fonction: "ia_ocr_documents", tailles: TOUTES, fraicheurS: 600,
    options: [OPT_LIGNES],
    charger: async (ctx, o, t) => {
      const j = aujourdhui(ctx);
      const where = { soumisParId: ctx.utilisateur.id, creeLe: { gte: debutJourQuebec(`${j.slice(0, 8)}01`) } };
      const [total, recus] = await Promise.all([
        ctx.db.recuScan.count({ where }),
        // Ni `lecture` ni `texte` : ils contiennent les montants.
        ctx.db.recuScan.findMany({ where, orderBy: { creeLe: "desc" }, take: 12, select: { statut: true, creeLe: true, nomFichier: true, noteTerrain: true } }),
      ]);
      if (!total) return vide("Aucun reçu envoyé ce mois-ci.", "/m/recu");
      if (t === "petit") return { genre: "chiffre", valeur: String(total), libelle: total > 1 ? "reçus ce mois-ci" : "reçu ce mois-ci", lien: "/m/recu" };
      const l = liste(recus.map((r) => ({
        titre: court(r.noteTerrain || r.nomFichier || "Reçu", 60),
        sous: jourCourt(aujourdhuiQuebec(r.creeLe)),
        valeur: STATUT_RECU[r.statut]?.texte ?? r.statut,
        ton: STATUT_RECU[r.statut]?.ton ?? "neutre",
      })), t, o, "/m/recu");
      return l.genre === "liste" ? { ...l, plus: total > l.lignes.length ? total - l.lignes.length : undefined } : l;
    },
  },
  {
    id: "terrain.raccourcis",
    titre: "Raccourcis terrain",
    description: "Gros boutons : pointer, ma journée, rapport / imprévu / photos du chantier du jour, reçu, camion.",
    categorie: "terrain", icone: "LayoutGrid", roles: TERRAIN, tailles: DEUX, fraicheurS: 600,
    options: [
      { cle: "rapport", libelle: "Bouton du rapport du chantier du jour", type: "bascule", defaut: true },
      { cle: "recu", libelle: "Bouton Envoyer un reçu", type: "bascule", defaut: true },
      { cle: "camion", libelle: "Bouton Mon camion", type: "bascule", defaut: true },
    ],
    charger: async (ctx, o) => {
      const boutons: { libelle: string; lien: string; icone?: string }[] = [
        { libelle: "Pointer", lien: "/pointage", icone: "Clock" },
        { libelle: "Ma journée", lien: "/m/jour", icone: "MapPin" },
      ];
      if (bascule(o, "rapport", true)) {
        const j = aujourdhui(ctx);
        const c = chantiersDe(await mesTaches(ctx, j, j))[0];
        if (c) boutons.push({ libelle: "Rapport · imprévu · photos", lien: `/m/rapport/${c.id}`, icone: "ClipboardList" });
      }
      if (bascule(o, "recu", true) && (ctx.utilisateur.role === "FIELD" || ctx.utilisateur.role === "CHARGE_PROJET")) boutons.push({ libelle: "Envoyer un reçu", lien: "/m/recu", icone: "Receipt" });
      if (bascule(o, "camion", true)) boutons.push({ libelle: "Mon camion", lien: "/m/camion", icone: "Truck" });
      return { genre: "actions", boutons };
    },
  },
  // ── Équipe ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    id: "equipe.sur-mon-chantier",
    titre: "Qui est sur mon chantier",
    description: "Les prénoms des personnes prévues aujourd'hui sur mes chantiers, et qui est déjà pointé.",
    categorie: "equipe", icone: "Users", roles: TERRAIN, fonction: "projets", tailles: LISTE, fraicheurS: 300,
    options: [OPT_LIGNES],
    charger: async (ctx, o, t) => {
      const j = aujourdhui(ctx);
      const ids = await mesProjets(ctx, j, j);
      if (!ids.length) return vide("Aucun chantier à ton nom aujourd'hui.", "/m/jour");
      const [taches, ouverts] = await Promise.all([
        ctx.db.scheduleTask.findMany({
          where: { projectId: { in: ids }, isMilestone: false, dateDebut: { lte: dateJour(j) }, dateFin: { gte: dateJour(j) } },
          take: 60,
          select: { projectId: true, project: { select: { name: true } }, assignedToUser: { select: { id: true, name: true } }, assignments: { select: { resource: { select: { id: true, nom: true, type: true, userId: true } } } } },
        }),
        ctx.db.timeClockEntry.findMany({ where: { projectId: { in: ids }, clockOut: null }, take: 40, select: { projectId: true, resourceId: true, resource: { select: { nom: true, userId: true } } } }),
      ]);
      // Une personne = son compte (userId) ou sa fiche d'employé ; moi exclu.
      const moi = (userId: string | null | undefined, resId: string | null | undefined) => userId === ctx.utilisateur.id || (!!resId && resId === ctx.utilisateur.resourceId);
      const gens = new Map<string, { nom: string; projet: string; pointe: boolean }>();
      const ajouter = (cle: string, projectId: string, nom: string, projet: string, pointe = false) => {
        const k = `${projectId}:${cle}`;
        const g = gens.get(k);
        if (g) g.pointe = g.pointe || pointe;
        else gens.set(k, { nom: prenom(nom), projet, pointe });
      };
      for (const x of taches) {
        if (x.assignedToUser && !moi(x.assignedToUser.id, null)) ajouter(`u:${x.assignedToUser.id}`, x.projectId, x.assignedToUser.name, x.project.name);
        for (const a of x.assignments) {
          const r = a.resource;
          if (r.type !== "EMPLOYE" || moi(r.userId, r.id)) continue;
          ajouter(r.userId ? `u:${r.userId}` : `r:${r.id}`, x.projectId, r.nom, x.project.name);
        }
      }
      const nomsProjets = new Map(taches.map((x) => [x.projectId, x.project.name]));
      for (const e of ouverts) {
        if (!e.projectId || moi(e.resource.userId, e.resourceId)) continue;
        ajouter(e.resource.userId ? `u:${e.resource.userId}` : `r:${e.resourceId}`, e.projectId, e.resource.nom, nomsProjets.get(e.projectId) ?? "Chantier", true);
      }
      if (!gens.size) return vide("Personne d'autre de prévu sur tes chantiers aujourd'hui.", "/m/jour");
      const lignes = [...gens.values()].sort((a, b) => a.projet.localeCompare(b.projet, "fr") || a.nom.localeCompare(b.nom, "fr"));
      return liste(lignes.map((g) => ({ titre: g.nom, sous: g.projet, valeur: g.pointe ? "pointé" : undefined, ton: g.pointe ? "bon" : "neutre" })), t, o, "/m/jour");
    },
  },
  {
    id: "equipe.conges",
    titre: "Congés et absences",
    description: "Les congés, indisponibilités et formations à venir : les miens ou ceux de toute l'équipe.",
    categorie: "equipe", icone: "Palmtree", roles: TERRAIN, tailles: LISTE, fraicheurS: 1800,
    options: [
      { cle: "filtre", libelle: "De qui", type: "choix", defaut: "tous", choix: [{ valeur: "miens", libelle: "Les miens" }, { valeur: "tous", libelle: "Toute l'équipe" }] },
      { cle: "jours", libelle: "Jours à venir", type: "nombre", defaut: 14, min: 1, max: 60 },
      OPT_LIGNES,
    ],
    charger: async (ctx, o, t) => {
      const j = aujourdhui(ctx);
      const de = debutJourQuebec(j);
      const a = finJourQuebec(decalerJour(j, nombre(o, "jours", 14, 1, 60)));
      const miens = choix(o, "filtre", "tous") === "miens";
      const evs = await ctx.db.evenementAgenda.findMany({
        where: {
          type: { in: ["CONGE", "INDISPONIBLE", "FORMATION"] },
          debut: { lt: a },
          OR: [{ recFreq: null, fin: { gt: de } }, { recFreq: { not: null }, OR: [{ recFin: null }, { recFin: { gte: de } }] }],
          ...(miens ? { participants: { some: { userId: ctx.utilisateur.id } } } : {}),
        },
        orderBy: { debut: "asc" },
        take: 40,
        select: {
          id: true, titre: true, type: true, debut: true, fin: true, journeeEntiere: true, visibilite: true, createurId: true,
          recFreq: true, recJours: true, recFin: true, exceptions: true,
          participants: { select: { userId: true, user: { select: { name: true } } } },
        },
      });
      const lignes: (LigneWidget & { tri: number })[] = [];
      for (const ev of evs) {
        const niveau = niveauVisibilite({ visibilite: ev.visibilite, createurId: ev.createurId, participantIds: ev.participants.map((p) => p.userId) }, { id: ctx.utilisateur.id, role: ctx.utilisateur.role });
        if (niveau === "rien") continue;
        const qui = ev.participants.length ? ev.participants.map((p) => prenom(p.user.name)).join(", ") : "Toute l'équipe";
        for (const oc of occurrences(ev, de, a).slice(0, 4)) {
          const j1 = aujourdhuiQuebec(oc.debut);
          const j2 = aujourdhuiQuebec(new Date(oc.fin.getTime() - 1));
          lignes.push({
            titre: qui,
            sous: niveau === "details" ? `${typeAgenda(ev.type).label} · ${court(ev.titre, 50)}` : "Occupé",
            valeur: j1 === j2 ? jourCourt(j1) : `${jourCourt(j1)} au ${jourCourt(j2)}`,
            ton: j1 <= j ? "attention" : "neutre",
            tri: oc.debut.getTime(),
          });
        }
      }
      if (!lignes.length) return vide(miens ? "Aucun congé à ton nom à venir." : "Personne en congé ces jours-ci.", "/planification");
      return liste(lignes.sort((x, y) => x.tri - y.tri).map(({ tri: _t, ...l }) => l), t, o, "/planification");
    },
  },
  {
    id: "equipe.pointes-maintenant",
    titre: "Qui est pointé",
    description: "Les employés pointés en ce moment, depuis quand et sur quel chantier.",
    categorie: "equipe", icone: "UserCheck", roles: BUREAU, fonction: "pointage", tailles: TOUTES, fraicheurS: 120,
    options: [OPT_LIGNES],
    charger: async (ctx, o, t) => {
      const where = { clockOut: null };
      const [total, entrees] = await Promise.all([
        ctx.db.timeClockEntry.count({ where }),
        ctx.db.timeClockEntry.findMany({ where, orderBy: { clockIn: "asc" }, take: 12, select: { clockIn: true, resource: { select: { nom: true } }, project: { select: { name: true } } } }),
      ]);
      if (!total) return vide("Personne n'est pointé en ce moment.", "/pointage");
      if (t === "petit") return { genre: "chiffre", valeur: String(total), libelle: total > 1 ? "personnes pointées" : "personne pointée", lien: "/pointage" };
      const j = aujourdhui(ctx);
      const l = liste(entrees.map((e) => {
        const jour = aujourdhuiQuebec(e.clockIn);
        return { titre: e.resource.nom, sous: e.project?.name ?? "Sans chantier", valeur: jour === j ? heureQc(e.clockIn) : `${jourCourt(jour)} ${heureQc(e.clockIn)}`, ton: jour === j ? ("bon" as const) : ("attention" as const) };
      }), t, o, "/pointage");
      return l.genre === "liste" ? { ...l, plus: total > l.lignes.length ? total - l.lignes.length : undefined } : l;
    },
  },
  {
    id: "equipe.verifications-camions",
    titre: "Vérifications des camions",
    description: "Les camions actifs dont la vérification hebdomadaire n'est pas encore faite cette semaine.",
    categorie: "equipe", icone: "ClipboardCheck", roles: ["SUPERADMIN", "ADMIN", "OFFICE"], fonction: "flotte", tailles: TOUTES, fraicheurS: 1800,
    options: [OPT_LIGNES],
    charger: async (ctx, o, t) => {
      const semaine = lundiDe(aujourdhui(ctx));
      const [camions, insp] = await Promise.all([
        ctx.db.vehicle.findMany({ where: { actif: true, statut: "ACTIF" }, orderBy: [{ numeroUnite: "asc" }, { nom: "asc" }], take: 50, select: { id: true, nom: true, numeroUnite: true } }),
        ctx.db.vehicleInspection.findMany({ where: { semaine, genre: "HEBDO" }, take: 200, select: { vehicleId: true, problemeSignale: true } }),
      ]);
      if (!camions.length) return vide("Aucun camion actif dans la flotte.", "/equipe/vehicules");
      const faits = new Set(insp.map((i) => i.vehicleId));
      const probleme = new Set(insp.filter((i) => i.problemeSignale).map((i) => i.vehicleId));
      const manquants = camions.filter((c) => !faits.has(c.id));
      if (t === "petit") return { genre: "chiffre", valeur: `${camions.length - manquants.length}/${camions.length}`, libelle: "camions vérifiés cette semaine", ton: manquants.length ? "attention" : "bon", lien: "/equipe/vehicules" };
      const lignes: LigneWidget[] = [
        ...manquants.map((c) => ({ titre: nomVehicule(c), valeur: "à vérifier", ton: "attention" as const })),
        ...camions.filter((c) => probleme.has(c.id)).map((c) => ({ titre: nomVehicule(c), valeur: "problème signalé", ton: "alerte" as const })),
      ];
      if (!lignes.length) return { genre: "texte", texte: "Tous les camions sont vérifiés cette semaine.", lien: "/equipe/vehicules" };
      return liste(lignes, t, o, "/equipe/vehicules");
    },
  },
];
