/**
 * Bilan du funnel (2026-12-08) : tout ce qu'il faut décider, trié, en UN appel. Sert la page /dashboard (bloc du haut)
 * et l'outil MCP `bilan_funnel` (même fonction, même sortie).
 *  A urgent · B soumissions envoyées chaudes · C soumissions à faire · D à contacter · E entonnoir + constats · F ménage.
 * Réutilise : temps dans l'étape / traîne (regles.ts), soumissionsASigner (motifs CHAUDE / PAS_OUVERTE / DECISION),
 * calculerEntonnoir, grouper (doublons). Les leads bidon (bilan-regles.raisonBidon) sont exclus de tous les compteurs et %,
 * et listés dans le ménage. Lectures par prismaOrg (entreprise courante seulement). Fuseau : America/Toronto.
 */
import type { LeadSource, LeadStage } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId } from "@/lib/organisation/contexte";
import { reglagesDe } from "@/lib/reglages";
import { jourQuebec } from "@/lib/projects/calendrier";
import { instantQuebec } from "@/lib/fuseau-quebec";
import { soumissionsASigner, soumissionsDeLeadsPerdus } from "@/lib/soumissions/a-signer";
import { calculerEntonnoir, validiteEntonnoir, type Entonnoir } from "@/lib/leads/historique-etapes";
import { PAS_PROSPECTION } from "@/lib/marketing/cout-par-lead";
import { grouper } from "@/lib/doublons/detection";
import { lireDetails } from "@/lib/leads/details";
import {
  CLE_REGLAGE_SEUILS, LIBELLE_ETAPE, PREFIXE_RAPPEL, chronoPremierAppel, debutEtape, estAvisInfo, etatVisite, joursDepuis, lireSeuils, traine,
  type ChronoAppel,
} from "./regles";
import { FILTRE_AVIS } from "./avis";
import {
  LIBELLE_INCOHERENCE, budgetEnDollars, fourchette, genreMessage, incoherences, insightsEntonnoir, raisonBidon,
  scoreAContacter, scoreSoumission, type GenreIncoherence, type Insight,
} from "./bilan-regles";

export type VueBilan = "moi" | "tout";
export type Badge = "lead_paye" | "gros_budget" | "chaude" | "jamais_ouverte" | "decision" | "expire_bientot";
/** Action proposée sur la ligne ; l'interface et Claude la font avec les actions EXISTANTES du CRM. */
export type ActionRapide = "appeler" | "texto" | "fiche" | "etape" | "rappel" | "perdu" | "sans_reponse" | "soumission" | "fait" | "demain";

export interface Item {
  id: string;
  leadId?: string;
  quoteId?: string;
  /** Avis du système (tâche) : « fait » = tache_statut FAIT, « demain » = tableau_bord.reporterADemain. */
  todoId?: string;
  titre: string;
  pourquoi: string;
  score: number;
  jours?: number;
  /** Montant (équipe seulement : absent quand `montants` est faux). */
  montant?: number;
  telephone?: string;
  adresse?: string;
  /** Sous-groupe dans la section (C, D). */
  groupe?: string;
  href: string;
  actions: ActionRapide[];
  badges?: Badge[];
  /** L4-08 : premier appel pas encore fait (« Nouveau ») : minutes OUVRABLES depuis l'arrivée, cible 5 min. */
  chronoAppel?: ChronoAppel;
  /** L4-09 : jours depuis la fin de la visite (soumissions à faire). */
  joursDepuisVisite?: number;
}
export interface MenageGroupe {
  cle: "bidon" | "doublons" | GenreIncoherence | "envoyees_perdus" | "brouillons";
  titre: string;
  nombre: number;
  elements: { id: string; titre: string; detail: string; href: string }[];
  /** Correction en lot (aperçu + confirmation dans l'interface), ou null = à régler à la main / ailleurs. */
  correction: { libelle: string; effet: string; lien?: string } | null;
}
export interface FunnelInsights {
  jours: number;
  total: number;
  bidonExclus: number;
  marches: Entonnoir["marches"];
  parSource: Entonnoir["parSource"];
  insights: Insight[];
}
export interface BilanFunnel {
  vue: VueBilan;
  genereLe: string;
  dureeMs: number;
  resume: {
    ouvertes: number;
    traine: number;
    /** Rôle finance seulement (même règle que la ligne d'argent du tableau de bord). */
    signeMois: { montant: number; nb: number } | null;
    prochainChantier?: { client: string; date: string };
  };
  urgent: Item[];
  soumissionsChaudes: Item[];
  soumissionsAFaire: Item[];
  aContacter: Item[];
  funnel: FunnelInsights;
  menage: MenageGroupe[];
}

const JOUR = 86_400_000;
const FERMEES: LeadStage[] = ["GAGNE", "PERDU", "FINI", "EN_COURS"];
const A_FAIRE: LeadStage[] = ["SOUMISSION_A_FAIRE", "CORRECTION_SOUMISSION", "PROPOSITION_3D"];
const D_STAGES: LeadStage[] = ["NOUVEAU", "APPEL_SANS_REPONSE", "A_RELANCER", "PAS_SUR", "PLUS_TARD"];
/** Étapes où l'équipe a déjà décidé d'attendre (ou une soumission est en jeu) : pas dans « soumissions à faire » par le RDV. */
const ATTENTE_CHOISIE: LeadStage[] = ["SOUMISSION", "PAS_SUR", "PLUS_TARD", "EN_ATTENTE"];
const ACTIONS_LEAD: ActionRapide[] = ["appeler", "texto", "fiche", "etape", "rappel", "perdu"];

const tel = (t: string | null | undefined) => (t && t.replace(/\D/g, "").length >= 10 ? t : undefined);
const adresse = (...p: (string | null | undefined)[]) => p.filter(Boolean).join(", ") || undefined;
const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;

export async function getBilanFunnel(opts: {
  userId: string;
  vue: VueBilan;
  /** Période de l'entonnoir (30, 90, 180 ; défaut 90). */
  jours?: number;
  /** Montants des soumissions (équipe : ADMIN / OFFICE et plus). */
  montants: boolean;
  /** Montant signé ce mois (rôle finance). */
  finance: boolean;
  maintenant?: Date;
}): Promise<BilanFunnel> {
  const t0 = Date.now();
  const now = opts.maintenant ?? new Date();
  const jours = Math.min(730, Math.max(7, Math.round(opts.jours ?? 90)));
  const { db } = await prismaOrg();
  const orgId = await getOrgId();
  const [a, m, j] = jourQuebec(now).split("-").map(Number);
  const debutJour = instantQuebec(a, m, j, 0);
  const debutMois = instantQuebec(a, m, 1, 0);
  const dans24h = new Date(now.getTime() + JOUR);
  const dans48h = new Date(now.getTime() + 2 * JOUR);
  const il7j = new Date(now.getTime() - 7 * JOUR);
  const il14j = new Date(now.getTime() - 14 * JOUR);
  const depuisCohorte = new Date(now.getTime() - jours * JOUR);
  const filtreVue = opts.vue === "moi" ? { OR: [{ assignedToId: opts.userId }, { assignedToId: null }] } : {};

  const [leads, seuilsBruts, signatures, avis, rdvClients, expirent, perdusEnvoyes, brouillons, cohorte, signees, chantier] = await Promise.all([
    db.lead.findMany({
      where: { stage: { notIn: FERMEES }, archivedAt: null, ...filtreVue },
      select: {
        id: true, title: true, stage: true, phone: true, rdvAt: true, address: true, city: true, createdAt: true, source: true,
        description: true, details: true, followupCount: true, premierAppelLe: true,
        _count: { select: { activities: { where: { type: "APPEL" } } } },
        appointments: { where: { dateHeure: { lte: now } }, select: { dateHeure: true, dureeMin: true, statut: true }, orderBy: { dateHeure: "desc" }, take: 10 },
        activities: { orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
        todos: { where: { statut: { not: "FAIT" }, titre: { startsWith: PREFIXE_RAPPEL } }, select: { echeance: true }, orderBy: { echeance: "asc" }, take: 1 },
        messages: { orderBy: { createdAt: "desc" }, take: 1, select: { direction: true, body: true, createdAt: true, channel: true } },
        quotes: { where: { status: { in: ["BROUILLON", "ENVOYE", "ACCEPTE"] } }, select: { id: true, status: true, numero: true, contrat: { select: { valideLe: true } } } },
      },
    }),
    reglagesDe(orgId).lire(CLE_REGLAGE_SEUILS),
    soumissionsASigner(now).catch(() => []),
    db.todo.findMany({
      where: FILTRE_AVIS,
      select: { id: true, titre: true, description: true, createdAt: true, echeance: true, leadId: true, assignedToId: true, lead: { select: { title: true, phone: true, assignedToId: true } } },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
    db.client.findMany({ where: { rdvAt: { gte: now, lt: dans24h } }, select: { id: true, name: true, rdvAt: true, address: true, city: true, phone: true } }),
    db.quote.findMany({
      where: { status: "ENVOYE", dateValidite: { gte: now, lte: dans48h }, lead: { stage: { notIn: FERMEES } } },
      select: { id: true, numero: true, dateValidite: true, leadId: true, lead: { select: { title: true, phone: true, assignedToId: true } } },
    }),
    soumissionsDeLeadsPerdus().catch(() => []),
    db.quote.findMany({ where: { status: "BROUILLON", createdAt: { lt: il14j } }, select: { id: true, numero: true, createdAt: true, lead: { select: { title: true } }, client: { select: { name: true } } }, take: 200 }),
    db.lead.findMany({
      where: { createdAt: { gte: depuisCohorte }, AND: [PAS_PROSPECTION] },
      select: { id: true, title: true, stage: true, source: true, createdAt: true, perduRaison: true, description: true, details: true, phone: true, archivedAt: true, etapesHistorique: { select: { de: true, a: true, le: true } },
        _count: { select: { messages: { where: { direction: "INBOUND" } } } } },
      take: 5000,
    }),
    opts.finance ? db.quote.findMany({ where: { signedAt: { gte: debutMois } }, select: { total: true } }) : Promise.resolve(null),
    db.project.findFirst({ where: { status: "PLANIFIE", dateDebut: { gte: debutJour } }, orderBy: { dateDebut: "asc" }, select: { dateDebut: true, client: { select: { name: true } } } }),
  ]);

  // ── Leads bidon : exclus partout sauf du ménage ───────────────────────────
  const bidon = new Map<string, string>();
  for (const l of leads) { const r = raisonBidon({ titre: l.title, description: l.description, details: l.details, telephone: l.phone }); if (r) bidon.set(l.id, r); }
  const bons = leads.filter((l) => !bidon.has(l.id));
  const parId = new Map(leads.map((l) => [l.id, l]));
  const idsVue = new Set(leads.map((l) => l.id));

  // Temps dans l'étape (même calcul que « Ma journée »)
  const changements = leads.length
    ? await db.leadEtapeChangement.groupBy({ by: ["leadId"], where: { leadId: { in: leads.map((l) => l.id) }, de: { not: null } }, _max: { le: true } })
    : [];
  const dernier = new Map(changements.map((c) => [c.leadId, c._max.le]));
  const seuils = lireSeuils(seuilsBruts);
  // L4-09 : « visite → soumission envoyée » compté depuis la FIN DE LA VISITE (lib/rendement/delais.ts), seuil réglable.
  const seuilVisiteJ = seuils.SOUMISSION_A_FAIRE ?? 3;
  const visite = new Map(leads.map((l) => [l.id, etatVisite({ rdvs: l.appointments, rdvAt: l.rdvAt, envoyee: l.quotes.some((q) => q.status === "ENVOYE" || q.status === "ACCEPTE") }, now, seuilVisiteJ)]));
  const etat = new Map<string, { jours: number; raison: string | null }>();
  for (const l of leads) {
    const depuis = debutEtape(dernier.get(l.id) ?? null, l.activities[0]?.createdAt ?? null, l.createdAt);
    etat.set(l.id, { jours: joursDepuis(depuis, now), raison: traine({ stage: l.stage, depuis, rdvAt: l.rdvAt, rappelLe: l.todos[0]?.echeance ?? null, finVisite: visite.get(l.id)!.finVisite }, now, seuils) });
  }

  // ── A. Urgent ─────────────────────────────────────────────────────────────
  const urgent: Item[] = [];
  const dejaUrgent = new Set<string>();
  const pousser = (it: Item) => { if (it.leadId) { if (dejaUrgent.has(it.leadId)) return; dejaUrgent.add(it.leadId); } urgent.push(it); };
  // A1 messages entrants restés sans réponse (7 derniers jours)
  for (const l of bons) {
    const msg = l.messages[0];
    if (!msg || msg.direction !== "INBOUND" || msg.createdAt < il7j) continue;
    const g = genreMessage(msg.body);
    const extrait = msg.body.replace(/\s+/g, " ").slice(0, 90);
    const quand = joursDepuis(msg.createdAt, now);
    pousser({
      id: `msg:${l.id}`, leadId: l.id, titre: l.title, href: `/leads/${l.id}?onglet=conversation`, telephone: tel(l.phone),
      pourquoi: `${g === "pas_recu" ? "dit ne pas avoir reçu sa soumission" : g === "annulation" ? "annulation ou report de RDV" : "message sans réponse"} · « ${extrait} »${quand ? ` · ${quand} j` : ""}`,
      score: g === "autre" ? 80 : 100, actions: ["appeler", "texto", "fiche", "etape"],
    });
  }
  // A2 avis du système à traiter (reprise humaine, réponse à traiter…)
  for (const t of avis) {
    if (estAvisInfo(t.titre) || t.titre.startsWith(PREFIXE_RAPPEL)) continue;
    if (t.echeance && t.echeance > dans24h) continue;
    if (t.leadId && bidon.has(t.leadId)) continue;
    const aMoi = opts.vue === "tout" || !t.assignedToId || t.assignedToId === opts.userId || t.lead?.assignedToId === opts.userId;
    if (!aMoi) continue;
    pousser({
      id: `todo:${t.id}`, todoId: t.id, leadId: t.leadId ?? undefined, titre: t.lead?.title ?? t.titre, href: t.leadId ? `/leads/${t.leadId}?onglet=conversation` : "/taches",
      pourquoi: t.titre.replace(/^\S+\s/, "").slice(0, 100), telephone: tel(t.lead?.phone), score: 90,
      actions: t.leadId ? ["appeler", "texto", "fiche", "fait", "demain"] : ["fiche", "fait", "demain"],
    });
  }
  // A3 RDV dans les prochaines 24 h
  for (const l of bons) {
    if (!l.rdvAt || l.rdvAt < now || l.rdvAt >= dans24h) continue;
    const h = l.rdvAt.toLocaleString("fr-CA", { timeZone: "America/Toronto", weekday: "short", hour: "2-digit", minute: "2-digit" });
    pousser({ id: `rdv:${l.id}`, leadId: l.id, titre: l.title, href: `/leads/${l.id}`, telephone: tel(l.phone), adresse: adresse(l.address, l.city), pourquoi: `RDV ${h}${adresse(l.address, l.city) ? ` · ${adresse(l.address, l.city)}` : ""}`, score: 70, actions: ["appeler", "texto", "fiche"] });
  }
  for (const c of rdvClients) {
    const h = c.rdvAt!.toLocaleString("fr-CA", { timeZone: "America/Toronto", weekday: "short", hour: "2-digit", minute: "2-digit" });
    urgent.push({ id: `rdv-client:${c.id}`, titre: c.name, href: `/clients/${c.id}`, telephone: tel(c.phone), adresse: adresse(c.address, c.city), pourquoi: `RDV client ${h}${adresse(c.address, c.city) ? ` · ${adresse(c.address, c.city)}` : ""}`, score: 70, actions: ["appeler", "fiche"] });
  }
  // A4 soumission qui expire dans 48 h
  for (const q of expirent) {
    if (!q.leadId || bidon.has(q.leadId)) continue;
    if (opts.vue === "moi" && !idsVue.has(q.leadId)) continue;
    const h = Math.max(0, Math.round((q.dateValidite!.getTime() - now.getTime()) / 3_600_000));
    pousser({ id: `expire:${q.id}`, leadId: q.leadId, quoteId: q.id, titre: q.lead?.title ?? q.numero, href: `/devis/${q.id}`, telephone: tel(q.lead?.phone), pourquoi: `${q.numero} expire dans ${h} h`, score: 60, actions: ["appeler", "soumission", "fiche"], badges: ["expire_bientot"] });
  }
  urgent.sort((x, y) => y.score - x.score);

  // ── B. Soumissions envoyées (versions d'un même lead sur une ligne) ───────
  // Soumissions d'un client sans lead (L2A-31) : dans /devis/a-signer, pas dans ce bilan par lead.
  const sigVue = signatures.filter((s): s is (typeof signatures)[number] & { leadId: string } => !!s.leadId && !bidon.has(s.leadId) && (opts.vue === "tout" || idsVue.has(s.leadId)));
  const parLead = new Map<string, typeof sigVue>();
  for (const s of sigVue) { const id = s.leadId as string; parLead.set(id, [...(parLead.get(id) ?? []), s]); }
  const soumissionsChaudes: Item[] = [];
  for (const [leadId, ss] of parLead) {
    const vues = ss.reduce((n, s) => n + s.vues, 0);
    const recente = ss.some((s) => s.derniereVue && now.getTime() - new Date(s.derniereVue).getTime() <= 7 * JOUR);
    const montants = ss.map((s) => s.total);
    const max = Math.max(...montants), min = Math.min(...montants);
    const joursEnvoi = ss.map((s) => s.jours ?? 0);
    const jMin = Math.min(...joursEnvoi);
    const relances = Math.max(...ss.map((s) => s.relancesFaites));
    const motifs = new Set(ss.map((s) => s.motif));
    const badges: Badge[] = [];
    if (motifs.has("CHAUDE")) badges.push("chaude");
    if (motifs.has("PAS_OUVERTE")) badges.push("jamais_ouverte");
    if (motifs.has("DECISION")) badges.push("decision");
    if (max >= 35_000) badges.push("gros_budget");
    const numeros = ss.map((s) => s.numero.replace(/^SOU-\d{4}-/, "")).sort().join(" / ");
    const morceaux = [
      vues ? `ouverte ${vues} fois` : "jamais ouverte",
      `${jMin} j`,
      pluriel(relances, "relance"),
      ss.length > 1 ? `versions ${numeros}` : ss[0].numero,
    ];
    if (opts.montants) morceaux.push(fourchette(min, max));
    soumissionsChaudes.push({
      id: `sig:${leadId}`, leadId, quoteId: [...ss].sort((p, q) => (p.jours ?? 0) - (q.jours ?? 0))[0].quoteId, titre: ss[0].lead,
      pourquoi: morceaux.join(" · "), jours: jMin, telephone: tel(ss[0].telephone), href: `/leads/${leadId}`,
      ...(opts.montants ? { montant: max } : {}),
      score: Math.round(scoreSoumission({ vues, vueRecente: recente, montant: max, relancesFaites: relances, jours: jMin }) * 10) / 10,
      actions: ["appeler", "texto", "soumission", "fiche", "etape", "rappel", "perdu"], badges,
    });
  }
  soumissionsChaudes.sort((x, y) => y.score - x.score);

  // ── C. Soumissions à faire ────────────────────────────────────────────────
  const soumissionsAFaire: Item[] = [];
  const GROUPE_3D = "Proposition 3D : on attend le client";
  const groupeRetard = `En retard (visite > ${seuilVisiteJ * 24} h)`;
  for (const l of bons) {
    const envoyee = l.quotes.some((q) => q.status === "ENVOYE" || q.status === "ACCEPTE");
    const rdvPasse = !!l.rdvAt && l.rdvAt.getTime() < now.getTime() - JOUR / 2;
    const dansEtape = A_FAIRE.includes(l.stage);
    // RDV passé sans soumission envoyée, quelle que soit l'étape, sauf quand l'équipe a déjà choisi d'attendre
    if (!dansEtape && !(rdvPasse && !envoyee && !ATTENTE_CHOISIE.includes(l.stage))) continue;
    if (envoyee && !dansEtape) continue;
    // L4-09 : compté depuis la fin de la visite (dernier RDV non annulé / non absent, à défaut rdvAt), sinon depuis l'étape.
    const v = visite.get(l.id)!;
    const joursRdv = v.jours ?? etat.get(l.id)!.jours;
    const enRetard = v.finVisite ? v.enRetard : joursRdv >= seuilVisiteJ;
    const brouillon = l.quotes.find((q) => q.status === "BROUILLON");
    const etatEstim = !brouillon ? "aucune soumission" : brouillon.contrat?.valideLe ? `${brouillon.numero} prêt, contrat validé` : brouillon.contrat ? `${brouillon.numero} brouillon, contrat à valider` : `${brouillon.numero} brouillon`;
    const groupe = l.stage === "PROPOSITION_3D" ? GROUPE_3D : enRetard ? groupeRetard : "Récentes";
    soumissionsAFaire.push({
      id: `afaire:${l.id}`, leadId: l.id, quoteId: brouillon?.id, titre: l.title, groupe, jours: joursRdv, telephone: tel(l.phone), href: `/leads/${l.id}`,
      ...(v.jours != null ? { joursDepuisVisite: v.jours } : {}),
      pourquoi: [v.jours != null ? `Visite il y a ${v.jours} j` : `${joursRdv} j dans l'étape`, LIBELLE_ETAPE[l.stage] ?? l.stage, etatEstim].join(" · "),
      score: joursRdv, actions: brouillon ? ["soumission", "appeler", "fiche", "etape"] : ["fiche", "appeler", "etape"],
    });
  }
  const ordreC = [groupeRetard, "Récentes", GROUPE_3D];
  soumissionsAFaire.sort((x, y) => ordreC.indexOf(x.groupe!) - ordreC.indexOf(y.groupe!) || y.score - x.score);

  // ── D. À contacter ────────────────────────────────────────────────────────
  const aContacter: Item[] = [];
  const dansC = new Set(soumissionsAFaire.map((i) => i.leadId));
  for (const l of bons) {
    if (!D_STAGES.includes(l.stage) || dansC.has(l.id)) continue; // RDV passé : déjà dans « soumissions à faire »
    const e = etat.get(l.id)!;
    const rappel = l.todos[0]?.echeance ?? null;
    let groupe: string;
    if (l.stage === "NOUVEAU") groupe = "Premier appel jamais fait";
    else if (l.stage === "APPEL_SANS_REPONSE") groupe = "Appelé, pas répondu";
    else if (l.stage === "A_RELANCER" || (rappel && rappel <= now)) groupe = "Rappel dû";
    else if (!rappel) groupe = "Plus tard sans date de rappel";
    else continue; // pas sûr / plus tard avec un rappel à venir : pas maintenant
    const det = lireDetails(l.details);
    const budget = budgetEnDollars(det?.budget ?? null);
    const achete = l.source === "SOUMISSION_RENOVATION";
    const badges: Badge[] = [];
    if (achete && l.stage === "NOUVEAU" && now.getTime() - l.createdAt.getTime() > JOUR) badges.push("lead_paye");
    if (budget != null && budget >= 35_000) badges.push("gros_budget");
    const morceaux = [`${e.jours} j`, LIBELLE_ETAPE[l.stage] ?? l.stage];
    if (rappel && groupe === "Rappel dû") morceaux.push(`rappel dû depuis ${joursDepuis(rappel, now)} j`);
    if (l.followupCount) morceaux.push(pluriel(l.followupCount, "relance"));
    if (budget != null) morceaux.push(`budget ${fourchette(budget, budget)}`);
    if (achete) morceaux.push("lead acheté");
    // L4-08 : chronomètre du premier appel (minutes ouvrables) ; null pour un vieux lead avancé ou le porte-à-porte.
    const chrono = chronoPremierAppel({ stage: l.stage, createdAt: l.createdAt, premierAppelLe: l.premierAppelLe, source: l.source, appels: l._count.activities }, now);
    aContacter.push({
      id: `contact:${l.id}`, leadId: l.id, titre: l.title, groupe, jours: e.jours, telephone: tel(l.phone), href: `/leads/${l.id}`,
      ...(chrono && !chrono.fige ? { chronoAppel: chrono } : {}),
      pourquoi: morceaux.join(" · "), score: scoreAContacter({ jours: e.jours, achete, budget }),
      actions: l.stage === "NOUVEAU" || l.stage === "APPEL_SANS_REPONSE" ? [...ACTIONS_LEAD, "sans_reponse"] : ACTIONS_LEAD, badges,
    });
  }
  const ordreD = ["Premier appel jamais fait", "Appelé, pas répondu", "Rappel dû", "Plus tard sans date de rappel"];
  aContacter.sort((x, y) => ordreD.indexOf(x.groupe!) - ordreD.indexOf(y.groupe!) || y.score - x.score);

  // ── E. Entonnoir sans les leads bidon ─────────────────────────────────────
  const cohorteBonne = cohorte.filter((l) => !raisonBidon({ titre: l.title, description: l.description, details: l.details, telephone: l.phone }));
  const ent = calculerEntonnoir(cohorteBonne.map((l) => ({ id: l.id, stage: l.stage, source: l.source as LeadSource | null, createdAt: l.createdAt, perduRaison: l.perduRaison, passages: l.etapesHistorique, aRepondu: l._count.messages > 0, validite: validiteEntonnoir(l) })));
  const funnel: FunnelInsights = { jours, total: ent.total, bidonExclus: cohorte.length - cohorteBonne.length, marches: ent.marches, parSource: ent.parSource, insights: insightsEntonnoir(ent) };

  // ── F. Ménage ─────────────────────────────────────────────────────────────
  const menage: MenageGroupe[] = [];
  const fiche = (l: { id: string; title: string }, detail: string) => ({ id: l.id, titre: l.title, detail, href: `/leads/${l.id}` });
  if (bidon.size) menage.push({
    cle: "bidon", titre: "Leads bidon suspects", nombre: bidon.size,
    elements: [...bidon].map(([id, r]) => fiche(parId.get(id)!, r)),
    correction: { libelle: "Classer perdus", effet: "Chaque lead passe à « Perdu » (raison « Autre », note « Lead non valide : sollicitation ou essai »). Rien n'est envoyé." },
  });
  const doublons = grouper(bons.map((l) => ({ id: l.id, nom: `${l.title} ${l.city ?? ""}`, telephone: l.phone, courriel: null })));
  if (doublons.length) menage.push({
    cle: "doublons", titre: "Doublons (même téléphone ou même nom + ville)", nombre: doublons.length,
    elements: doublons.map((g) => ({ id: g.fiches.map((f) => f.id).join(","), titre: g.fiches.map((f) => parId.get(f.id)!.title).join(" / "), detail: g.raison, href: `/leads/${g.fiches[0].id}` })),
    correction: { libelle: "Fusionner", effet: "La fusion demande de choisir la fiche gardée : page des doublons.", lien: "/clients/doublons" },
  });
  const parGenre = new Map<GenreIncoherence, { id: string; titre: string; detail: string; href: string }[]>();
  for (const l of bons) {
    const e = etat.get(l.id)!;
    for (const g of incoherences({ stage: l.stage, rdvAt: l.rdvAt, telephone: l.phone, joursDansEtape: e.jours, soumissionEnvoyee: l.quotes.some((q) => q.status === "ENVOYE" || q.status === "ACCEPTE") }, now)) {
      parGenre.set(g, [...(parGenre.get(g) ?? []), fiche(l, `${e.jours} j dans l'étape`)]);
    }
  }
  const correctionIncoherence: Record<GenreIncoherence, MenageGroupe["correction"]> = {
    soumission_sans_envoi: { libelle: "Remettre à « Soumission à faire »", effet: "Chaque lead passe à « Soumission à faire ». Rien n'est envoyé." },
    rdv_passe: { libelle: "Passer à « Soumission à faire »", effet: "Chaque lead passe à « Soumission à faire » (la visite est faite). Rien n'est envoyé." },
    rdv_sans_date: null,
    soumission_sans_tel: null,
  };
  for (const [g, el] of parGenre) menage.push({ cle: g, titre: LIBELLE_INCOHERENCE[g], nombre: el.length, elements: el, correction: correctionIncoherence[g] });
  if (perdusEnvoyes.length) menage.push({
    cle: "envoyees_perdus", titre: "Soumissions encore « envoyées » de leads perdus", nombre: perdusEnvoyes.length,
    elements: perdusEnvoyes.map((q) => ({ id: q.id, titre: q.lead?.title ?? q.numero, detail: q.numero, href: `/devis/${q.id}` })),
    correction: { libelle: "Classer refusées", effet: "Chaque soumission passe à « Refusée » ; ses relances s'arrêtent. Rien n'est envoyé." },
  });
  if (brouillons.length) menage.push({
    cle: "brouillons", titre: "Brouillons de plus de 14 jours", nombre: brouillons.length,
    elements: brouillons.map((q) => ({ id: q.id, titre: q.lead?.title ?? q.client?.name ?? q.numero, detail: `${q.numero} · ${joursDepuis(q.createdAt, now)} j`, href: `/devis/${q.id}` })),
    correction: { libelle: "Annuler les brouillons", effet: "Chaque brouillon jamais envoyé est annulé (archivé, hors des statistiques). Le lead et ses relances ne changent pas." },
  });

  // ── Résumé ────────────────────────────────────────────────────────────────
  const resume: BilanFunnel["resume"] = {
    ouvertes: bons.length,
    traine: bons.filter((l) => etat.get(l.id)!.raison).length,
    signeMois: signees ? { montant: Math.round(signees.reduce((s, q) => s + Number(q.total), 0) * 100) / 100, nb: signees.length } : null,
    ...(chantier?.dateDebut ? { prochainChantier: { client: chantier.client.name, date: jourQuebec(chantier.dateDebut) } } : {}),
  };

  return { vue: opts.vue, genereLe: now.toISOString(), dureeMs: Date.now() - t0, resume, urgent, soumissionsChaudes, soumissionsAFaire, aContacter, funnel, menage };
}
