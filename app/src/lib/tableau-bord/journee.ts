/**
 * Tableau de bord « Ma journée » (2026-12-02) : ce qu'il faut faire MAINTENANT.
 * Avant : bloc revenus, clients récents, fil d'activité, heures… et une liste de 154 tâches dont ~140 avis jamais fermés ;
 * L'admin et Jean allaient directement aux leads. Ici : 4 compteurs, fiches par étape (qui traînent), liste « Maintenant »,
 * agenda de 7 jours, une ligne d'argent (finance) et le nombre de vieux brouillons.
 * Lectures par prismaOrg (entreprise courante) ; utilisé par la page /dashboard et l'outil MCP `tableau_de_bord`.
 */
import type { Role } from "@prisma/client";
import { evenementsAgendaVisibles } from "@/lib/agenda/serveur";
import { typeAgenda } from "@/lib/agenda/types";
import type { LeadStage } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId } from "@/lib/organisation/contexte";
import { reglagesDe } from "@/lib/reglages";
import { jourQuebec, plusJours } from "@/lib/projects/calendrier";
import { instantQuebec } from "@/lib/fuseau-quebec";
import { soumissionsASigner } from "@/lib/soumissions/a-signer";
import type { ActionItem } from "@/server/dashboard";
import {
  CLE_REGLAGE_SEUILS, ETAPES_COMPTEUR, LIBELLE_ETAPE, PREFIXE_RAPPEL,
  debutEtape, estAvisInfo, joursDepuis, lireSeuils, traine,
} from "./regles";
import { FILTRE_AVIS } from "./avis";

export type VueJournee = "moi" | "tout";

export interface FicheQuiTraine {
  id: string;
  titre: string;
  telephone: string | null;
  jours: number;
  raison: string;
  assigne: string | null;
}
export interface CompteurEtape {
  etape: LeadStage;
  libelle: string;
  total: number;
  traine: number;
  /** Fiches qui traînent, les plus vieilles d'abord. */
  fiches: FicheQuiTraine[];
}
export interface ElementMaintenant {
  cle: string;
  /** todo = tâche du système (bouton Fait / Demain) ; action = élément calculé (bouton Retirer) ; fiche = lead qui attend. */
  type: "todo" | "action" | "fiche";
  titre: string;
  detail: string | null;
  href: string;
  telephone: string | null;
  todoId: string | null;
  retard: boolean;
  date: string | null;
}
export interface EvenementAgenda {
  cle: string;
  quand: string;
  /** Jour de Québec AAAA-MM-JJ. */
  jour: string;
  avecHeure: boolean;
  type: "rdv" | "projet" | "service" | "equipe";
  titre: string;
  detail: string | null;
  adresse: string | null;
  href: string;
}
export interface MaJournee {
  vue: VueJournee;
  compteurs: { aAppeler: number; rdvAujourdhui: number; rdvSemaine: number; soumissionsAFaire: number; aSigner: number; aSignerChaudes: number };
  etapes: CompteurEtape[];
  totalOuvertes: number;
  totalTraine: number;
  maintenant: ElementMaintenant[];
  avisInfo: { id: string; titre: string; createdAt: string; href: string | null }[];
  agenda: EvenementAgenda[];
  finance: { signeMois: number; signeMoisNb: number; aEncaisser: number; enRetard: number; enRetardNb: number } | null;
  brouillonsVieux: number;
  chantierActif: boolean;
}

const A_APPELER: LeadStage[] = ["NOUVEAU", "APPEL_SANS_REPONSE", "A_RELANCER"];
const SOUMISSION_A_FAIRE: LeadStage[] = ["SOUMISSION_A_FAIRE", "CORRECTION_SOUMISSION"];
const ETAPES_FERMEES: LeadStage[] = ["GAGNE", "PERDU", "FINI"];

function hrefTodo(t: { leadId: string | null; clientId: string | null; projectId: string | null }): string {
  if (t.leadId) return `/leads/${t.leadId}`;
  if (t.projectId) return `/projets/${t.projectId}`;
  if (t.clientId) return `/clients/${t.clientId}`;
  return "/taches";
}

/**
 * @param actions éléments calculés de getDashboardData (soumission à faire, rappels, relances…), déjà filtrés des retraits.
 * @param finance montrer la ligne d'argent (rôle finance).
 */
export async function maJournee(opts: {
  userId: string;
  /** Plan 27 : rôle, pour la visibilité des événements d'agenda d'équipe (absent = OFFICE). */
  role?: Role;
  vue: VueJournee;
  /** Peut être une promesse (L10-03) : la page lance maJournee sans attendre getDashboardData ; attendue au besoin. */
  actions: ActionItem[] | Promise<ActionItem[]>;
  finance: boolean;
  maintenant?: Date;
}): Promise<MaJournee> {
  const now = opts.maintenant ?? new Date();
  const { db } = await prismaOrg();
  const orgId = await getOrgId();
  const aujourdhui = jourQuebec(now);
  const [a, m, j] = aujourdhui.split("-").map(Number);
  const debutJour = instantQuebec(a, m, j, 0);
  const finJour = instantQuebec(a, m, j, 23, 59);
  const dans7 = new Date(debutJour.getTime() + 7 * 86_400_000);
  const debutMois = instantQuebec(a, m, 1, 0);
  const il14j = new Date(now.getTime() - 14 * 86_400_000);
  const filtreVue = opts.vue === "moi" ? { OR: [{ assignedToId: opts.userId }, { assignedToId: null }] } : {};

  // L10-03 : l'agenda d'équipe et l'argent ne dépendent de rien d'autre → lancés avec la première vague (avant : 2 attentes
  // de plus, en série, après le calcul des fiches). Mêmes requêtes, mêmes résultats.
  const evsEquipeP = evenementsAgendaVisibles({ id: opts.userId, role: opts.role ?? "OFFICE" }, debutJour, dans7).catch(() => []);
  const financeP = opts.finance
    ? Promise.all([
        db.quote.findMany({ where: { signedAt: { gte: debutMois } }, select: { total: true } }),
        db.invoice.findMany({
          where: { statut: { in: ["ENVOYEE", "EN_RETARD"] } },
          select: { total: true, date: true, dateEcheance: true, payments: { where: { sens: "RECU" }, select: { montant: true } } },
        }),
      ])
    : null;
  // Rejet géré plus bas (await) ; évite un « unhandled rejection » si une autre lecture échoue avant.
  financeP?.catch(() => undefined);

  const [leads, seuilsBruts, signatures, avis, rdvClients, projets, visites, brouillonsVieux, chantiers] = await Promise.all([
    db.lead.findMany({
      where: { stage: { notIn: ETAPES_FERMEES }, ...filtreVue },
      select: {
        id: true, title: true, stage: true, phone: true, rdvAt: true, address: true, city: true, createdAt: true,
        assignedTo: { select: { name: true } },
        activities: { orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
        todos: { where: { statut: { not: "FAIT" }, titre: { startsWith: PREFIXE_RAPPEL } }, select: { echeance: true }, orderBy: { echeance: "asc" }, take: 1 },
      },
    }),
    reglagesDe(orgId).lire(CLE_REGLAGE_SEUILS),
    soumissionsASigner(now).catch(() => []),
    db.todo.findMany({
      where: { OR: [FILTRE_AVIS, { origine: "SIGNATURE", statut: { not: "FAIT" } }] },
      select: {
        id: true, titre: true, description: true, createdAt: true, echeance: true, origine: true, leadId: true, clientId: true, projectId: true,
        assignedToId: true, lead: { select: { phone: true, assignedToId: true } }, client: { select: { phone: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
    db.client.findMany({ where: { rdvAt: { gte: debutJour, lt: dans7 } }, select: { id: true, name: true, rdvAt: true, address: true, city: true } }),
    db.project.findMany({
      where: { status: { in: ["PLANIFIE", "EN_COURS"] }, dateDebut: { gte: debutJour, lt: dans7 } },
      select: { id: true, name: true, dateDebut: true, address: true, client: { select: { name: true } } },
    }),
    db.demandeService.findMany({
      where: { visiteLe: { gte: debutJour, lt: dans7 }, statut: { notIn: ["RESOLUE", "REFUSEE"] } },
      select: { id: true, numero: true, visiteLe: true, client: { select: { name: true, address: true, city: true } } },
    }),
    db.quote.count({ where: { status: "BROUILLON", createdAt: { lt: il14j } } }),
    db.project.count({
      where: { OR: [{ status: "EN_COURS" }, { status: "PLANIFIE", dateDebut: { lt: new Date(now.getTime() + 14 * 86_400_000) } }] },
    }),
  ]);

  // ── Fiches par étape ──────────────────────────────────────────────────────
  const seuils = lireSeuils(seuilsBruts);
  const changements = leads.length
    ? await db.leadEtapeChangement.groupBy({ by: ["leadId"], where: { leadId: { in: leads.map((l) => l.id) }, de: { not: null } }, _max: { le: true } })
    : [];
  const dernierChangement = new Map(changements.map((c) => [c.leadId, c._max.le]));
  const parEtape = new Map<LeadStage, CompteurEtape>();
  for (const e of ETAPES_COMPTEUR) parEtape.set(e, { etape: e, libelle: LIBELLE_ETAPE[e] ?? e, total: 0, traine: 0, fiches: [] });
  const leadsQuiTrainent = new Map<string, FicheQuiTraine & { etape: LeadStage }>();
  for (const l of leads) {
    let c = parEtape.get(l.stage);
    if (!c) {
      c = { etape: l.stage, libelle: LIBELLE_ETAPE[l.stage] ?? l.stage, total: 0, traine: 0, fiches: [] };
      parEtape.set(l.stage, c);
    }
    c.total++;
    const depuis = debutEtape(dernierChangement.get(l.id) ?? null, l.activities[0]?.createdAt ?? null, l.createdAt);
    const raison = traine({ stage: l.stage, depuis, rdvAt: l.rdvAt, rappelLe: l.todos[0]?.echeance ?? null }, now, seuils);
    if (raison) {
      c.traine++;
      const f = { id: l.id, titre: l.title, telephone: l.phone, jours: joursDepuis(depuis, now), raison, assigne: l.assignedTo?.name ?? null };
      c.fiches.push(f);
      leadsQuiTrainent.set(l.id, { ...f, etape: l.stage });
    }
  }
  const etapes = [...parEtape.values()].filter((c) => c.total > 0);
  for (const c of etapes) c.fiches.sort((x, y) => y.jours - x.jours);

  // ── Compteurs ─────────────────────────────────────────────────────────────
  const idsVue = new Set(leads.map((l) => l.id));
  const signaturesVue = opts.vue === "moi" ? signatures.filter((s) => !!s.leadId && idsVue.has(s.leadId)) : signatures;
  const rdvLeads = leads.filter((l) => l.rdvAt && l.rdvAt >= debutJour && l.rdvAt < dans7);
  const rappelDu = (l: (typeof leads)[number]) =>
    (l.stage === "PAS_SUR" || l.stage === "PLUS_TARD") && !!l.todos[0]?.echeance && l.todos[0].echeance <= finJour;
  const compteurs = {
    aAppeler: leads.filter((l) => A_APPELER.includes(l.stage) || rappelDu(l)).length,
    rdvAujourdhui: rdvLeads.filter((l) => l.rdvAt! <= finJour).length + rdvClients.filter((c) => c.rdvAt! <= finJour).length,
    rdvSemaine: rdvLeads.length + rdvClients.length,
    soumissionsAFaire: leads.filter((l) => SOUMISSION_A_FAIRE.includes(l.stage)).length,
    aSigner: signaturesVue.length,
    aSignerChaudes: signaturesVue.filter((s) => s.motif === "CHAUDE").length,
  };

  // ── Liste « Maintenant » ──────────────────────────────────────────────────
  type Candidat = ElementMaintenant & { rang: number; leadId: string | null };
  const candidats: Candidat[] = [];
  const avisInfo: MaJournee["avisInfo"] = [];
  for (const t of avis) {
    const aMoi = opts.vue === "tout" || !t.assignedToId || t.assignedToId === opts.userId || t.lead?.assignedToId === opts.userId;
    if (!aMoi) continue;
    if (t.origine == null && estAvisInfo(t.titre)) {
      avisInfo.push({ id: t.id, titre: t.titre, createdAt: t.createdAt.toISOString(), href: hrefTodo(t) });
      continue;
    }
    if (t.titre.startsWith(PREFIXE_RAPPEL) && t.echeance && t.echeance > finJour) continue; // rappel pour plus tard
    const retard = !!t.echeance && t.echeance < debutJour;
    candidats.push({
      cle: `todo:${t.id}`, type: "todo", titre: t.titre, detail: t.description?.slice(0, 140) ?? null, href: hrefTodo(t),
      telephone: t.lead?.phone ?? t.client?.phone ?? null, todoId: t.id, retard, date: (t.echeance ?? t.createdAt).toISOString(),
      rang: t.origine === "SIGNATURE" ? 1 : 0, leadId: t.leadId,
    });
  }
  for (const f of leadsQuiTrainent.values()) {
    if (f.etape !== "NOUVEAU" && f.etape !== "RDV_BOOKE") continue; // les autres : dans le compteur par étape
    candidats.push({
      cle: `fiche:${f.id}`, type: "fiche",
      titre: f.etape === "NOUVEAU" ? `Premier appel : ${f.titre}` : `RDV passé, mettre à jour : ${f.titre}`,
      detail: f.raison, href: `/leads/${f.id}`, telephone: f.telephone, todoId: null, retard: true, date: null,
      rang: f.etape === "NOUVEAU" ? 2 : 3, leadId: f.id,
    });
  }
  for (const x of await opts.actions) {
    if (x.kind === "rdv") continue; // dans l'agenda
    const leadId = x.href.startsWith("/leads/") ? x.href.slice(7) : null;
    if (opts.vue === "moi" && leadId && !idsVue.has(leadId)) continue;
    candidats.push({ cle: x.cle, titre: x.label, href: x.href, retard: x.retard, type: "action", detail: null, telephone: leadId ? leads.find((l) => l.id === leadId)?.phone ?? null : null, todoId: null, date: x.date ?? null, rang: x.retard ? 4 : 5, leadId });
  }
  // Un seul élément par lead (le plus prioritaire), puis rang, retard, date.
  candidats.sort((p, q) => p.rang - q.rang || Number(q.retard) - Number(p.retard) || (p.date ?? "9").localeCompare(q.date ?? "9"));
  const vus = new Set<string>();
  const maintenant: ElementMaintenant[] = [];
  for (const c of candidats) {
    if (c.leadId) {
      if (vus.has(c.leadId)) continue;
      vus.add(c.leadId);
    }
    const { rang: _r, leadId: _l, ...e } = c;
    maintenant.push(e);
  }

  // ── Agenda 7 jours ────────────────────────────────────────────────────────
  // Plan 27 : événements d'agenda d'équipe visibles (vue « moi » : les miens et ceux de toute l'équipe), un par jour couvert.
  const evsEquipe = (await evsEquipeP)
    .filter((e) => opts.vue !== "moi" || e.participantIds.length === 0 || e.participantIds.includes(opts.userId));
  const lignesEquipe: EvenementAgenda[] = [];
  for (const e of evsEquipe) {
    const t = typeAgenda(e.type);
    for (let k = 0; k < 7; k++) {
      const jq = plusJours(aujourdhui, k);
      const [ya, ym, yj] = jq.split("-").map(Number);
      const d0 = instantQuebec(ya, ym, yj, 0);
      const d1 = new Date(d0.getTime() + 86_400_000);
      if (!(e.debut < d1 && e.fin > d0)) continue;
      const premier = e.debut >= d0;
      lignesEquipe.push({
        cle: `equipe:${e.rawId}:${jq}`, quand: (premier ? e.debut : d0).toISOString(), jour: jq, avecHeure: premier && !e.journeeEntiere, type: "equipe",
        titre: e.titre, detail: e.occupe ? null : t.label, adresse: e.adresse, href: e.leadId ? `/leads/${e.leadId}` : e.clientId ? `/clients/${e.clientId}` : e.projectId ? `/projets/${e.projectId}` : "/planification",
      });
    }
  }
  const adresse = (...p: (string | null | undefined)[]) => p.filter(Boolean).join(", ") || null;
  const agenda: EvenementAgenda[] = [
    ...rdvLeads.map((l) => ({
      cle: `rdv:${l.id}`, quand: l.rdvAt!.toISOString(), jour: jourQuebec(l.rdvAt!), avecHeure: true, type: "rdv" as const,
      titre: `RDV ${l.title}`, detail: LIBELLE_ETAPE[l.stage] ?? null, adresse: adresse(l.address, l.city), href: `/leads/${l.id}`,
    })),
    ...rdvClients.map((c) => ({
      cle: `rdv-client:${c.id}`, quand: c.rdvAt!.toISOString(), jour: jourQuebec(c.rdvAt!), avecHeure: true, type: "rdv" as const,
      titre: `RDV client ${c.name}`, detail: null, adresse: adresse(c.address, c.city), href: `/clients/${c.id}`,
    })),
    ...projets.map((p) => ({
      cle: `projet:${p.id}`, quand: p.dateDebut!.toISOString(), jour: p.dateDebut!.toISOString().slice(0, 10), avecHeure: false, type: "projet" as const,
      titre: `Début du chantier ${p.name}`, detail: p.client.name, adresse: p.address, href: `/projets/${p.id}`,
    })),
    ...visites.map((v) => ({
      cle: `service:${v.id}`, quand: v.visiteLe!.toISOString(), jour: jourQuebec(v.visiteLe!), avecHeure: true, type: "service" as const,
      titre: `Visite de service ${v.numero}`, detail: v.client.name, adresse: adresse(v.client.address, v.client.city), href: `/service/${v.id}`,
    })),
    ...lignesEquipe,
  ].sort((x, y) => x.quand.localeCompare(y.quand));

  // ── Argent (rôle finance) ─────────────────────────────────────────────────
  let finance: MaJournee["finance"] = null;
  if (financeP) {
    const [signees, factures] = await financeP;
    let aEncaisser = 0;
    let enRetard = 0;
    let enRetardNb = 0;
    for (const f of factures) {
      const solde = Number(f.total) - f.payments.reduce((s, p) => s + Number(p.montant), 0);
      if (solde <= 0.005) continue;
      aEncaisser += solde;
      if ((f.dateEcheance ?? f.date).toISOString().slice(0, 10) < aujourdhui) {
        enRetard += solde;
        enRetardNb++;
      }
    }
    finance = {
      signeMois: Math.round(signees.reduce((s, q) => s + Number(q.total), 0) * 100) / 100,
      signeMoisNb: signees.length,
      aEncaisser: Math.round(aEncaisser * 100) / 100,
      enRetard: Math.round(enRetard * 100) / 100,
      enRetardNb,
    };
  }

  return {
    vue: opts.vue,
    compteurs,
    etapes,
    totalOuvertes: leads.length,
    totalTraine: leadsQuiTrainent.size,
    maintenant,
    avisInfo: avisInfo.slice(0, 30),
    agenda,
    finance,
    brouillonsVieux,
    chantierActif: chantiers > 0,
  };
}

/** Jours de l'agenda (aujourd'hui + 6) en AAAA-MM-JJ, pour regrouper l'affichage. */
export function joursAgenda(maintenant = new Date()): string[] {
  const j = jourQuebec(maintenant);
  return Array.from({ length: 7 }, (_, i) => plusJours(j, i));
}
