import { assistantPeutReprendre } from "@/lib/ia-leads/reprise";
import { journal } from "@/lib/journal";
import { NextResponse } from "next/server";
import { prismaOrg } from "@/lib/organisation/db";
import { executerJobsDus } from "@/lib/jobs/executer";
import { filetPeutReprendre, handleInboundMessage } from "@/lib/orchestrator";
import { candidatsFilet } from "@/lib/leads/filet-textos";
import { generateChantierNotifs } from "@/lib/chantier-notifs";
import { genererProgrammesVeille } from "@/lib/projects/programme";
import { dailyFinanceWatch } from "@/lib/accounting/finance-watch";
import { purgeQuotidienne } from "@/lib/visualiseur/deblocage";
import { scrapeAutoQuotidien } from "@/lib/actions/scrape-leads";
import { appelInterneValide } from "@/lib/securite/secret";
import { pourChaqueOrganisation, tacheOperatrice } from "@/lib/organisation/taches";
import { espacer } from "@/lib/jobs/espacement";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Leads clos / désabonnés : ignorés par la requête du filet (lib/leads/filet-textos.ts).
// On capte/journalise toujours, mais le bot ne répond PAS automatiquement
// (un humain a pris le relais, ou le lead est disqualifié).
const NO_AUTOREPLY = ["HANDOFF", "NON_QUALIFIE", "OPT_OUT", "GAGNE", "PERDU"];

// Verrou anti-chevauchement : l'inférence CPU est lente ; on sérialise les polls
// pour qu'un nouveau déclenchement (n8n toutes les 30 s) ne double pas le travail.
let pollRunning = false;

/**
 * L10-09 : les tâches « une fois par jour / par heure / par créneau » ne sont appelées qu'une fois par 5 min (au lieu de
 * toutes les 30 s) ; chacune garde en base sa clé « déjà fait », la décision d'agir reste la sienne (lib/jobs/espacement.ts).
 * Le filet des textos et les jobs dus restent à chaque passage.
 */
const INTERVALLE_TACHES_MS = 5 * 60_000;

/**
 * Worker : appelé par le workflow n8n « Lead Engine (poll auto) » (toutes les 30 s).
 * Tâches quotidiennes (notifs chantier, scrape, veille finance), filet de réponse de l’IA des leads pour
 * tout lead dont le dernier message est entrant (mode auto), puis les ScheduledJob dus.
 * Sérialisé par un verrou (pollRunning) pour ne pas chevaucher les appels IA lents.
 */
export async function POST(request: Request) {
  if (!appelInterneValide(request)) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }

  // Un seul poll à la fois : si le précédent tourne encore, on saute (no-op rapide).
  if (pollRunning) {
    return NextResponse.json({ ok: true, skipped: true });
  }
  pollRunning = true;
  try {
    return await runPoll();
  } finally {
    pollRunning = false;
  }
}

async function runPoll() {
  // 0b) Notifications chantier de la veille (jobs créés une fois par projet/jour).
  try {
    // Textos aux clients par le numéro Twilio de Exemple : module de l'opératrice (R1).
    await espacer("poll:generateChantierNotifs", INTERVALLE_TACHES_MS, () => tacheOperatrice(() => generateChantierNotifs()));
  } catch (e) {
    journal.error("[worker] generateChantierNotifs:", (e as Error).message);
  }

  // 0b-ter) Programme du lendemain dans le canal de chaque chantier (entre 17 h et 20 h, une fois par chantier/jour).
  try {
    await espacer("poll:genererProgrammesVeille", INTERVALLE_TACHES_MS, () => pourChaqueOrganisation({}, () => genererProgrammesVeille()));
  } catch (e) {
    journal.error("[worker] genererProgrammesVeille:", (e as Error).message);
  }

  // 0b-quater) Santé des projets : alertes de dépassement et résumé du lundi, une fois par jour en matinée (SANTE_PROJETS).
  try {
    const { planifierSanteProjets } = await import("@/lib/projects/sante-taches");
    await espacer("poll:planifierSanteProjets", INTERVALLE_TACHES_MS, () => pourChaqueOrganisation({}, () => planifierSanteProjets()));
  } catch (e) {
    journal.error("[worker] planifierSanteProjets:", (e as Error).message);
  }

  // 0b-septies) Filet de suivi des leads : une fois par jour en matinée (FILET_SUIVI, phase 4 des relances).
  try {
    const { planifierFilet } = await import("@/lib/leads/filet-suivi");
    await espacer("poll:planifierFilet", INTERVALLE_TACHES_MS, () => pourChaqueOrganisation({}, () => planifierFilet()));
  } catch (e) {
    journal.error("[worker] planifierFilet:", (e as Error).message);
  }

  // 0b-sexies) Camions et santé-sécurité : entretiens dus et rappel de la vérification hebdomadaire (FLOTTE, 1 fois par heure).
  try {
    const { planifierFlotte } = await import("@/lib/flotte/quotidien");
    await espacer("poll:planifierFlotte", INTERVALLE_TACHES_MS, () => pourChaqueOrganisation({}, () => planifierFlotte()));
  } catch (e) {
    journal.error("[worker] planifierFlotte:", (e as Error).message);
  }

  // 0b-quinquies) Vidéothèque : vidéos « avant / après les travaux » (jours ouvrables, vers 9 h et 14 h, VIDEOS_PROJETS).
  try {
    const { planifierVideosProjets } = await import("@/lib/videotheque/serveur");
    await espacer("poll:planifierVideosProjets", INTERVALLE_TACHES_MS, () => pourChaqueOrganisation({}, () => planifierVideosProjets()));
  } catch (e) {
    journal.error("[worker] planifierVideosProjets:", (e as Error).message);
  }

  // 0b-bis) Scrape RBQ nocturne automatique (si SCRAPER_ENABLED, 1×/jour).
  try {
    await espacer("poll:scrapeAutoQuotidien", INTERVALLE_TACHES_MS, () => tacheOperatrice(() => scrapeAutoQuotidien()));
  } catch (e) {
    journal.error("[worker] scrapeAutoQuotidien:", (e as Error).message);
  }

  // 0c) Vérification financière quotidienne (doublons → tâche d'alerte).
  try {
    // Module du CRM (tâche dans l'organisation) : chaque organisation active.
    await espacer("poll:dailyFinanceWatch", INTERVALLE_TACHES_MS, () => pourChaqueOrganisation({}, () => dailyFinanceWatch()));
  } catch (e) {
    journal.error("[worker] dailyFinanceWatch:", (e as Error).message);
  }

  // 0d) Visualiseur du site : suppression des photos et rendus de plus de 90 jours (une fois par jour).
  try {
    await espacer("poll:purgeQuotidienne", INTERVALLE_TACHES_MS, () => tacheOperatrice(() => purgeQuotidienne()));
  } catch (e) {
    journal.error("[worker] purge du visualiseur:", (e as Error).message);
  }

  // 0e) Porte-à-porte (plan 18) : purges Loi 25 et commissions dues, planifiées une fois par jour pour chaque organisation
  // qui a la fonction porte_a_porte (exécutées par le répartiteur, PAP_PURGE / PAP_COMMISSIONS_DUES).
  try {
    const { planifierTachesPap } = await import("@/lib/pap/taches");
    await espacer("poll:planifierTachesPap", INTERVALLE_TACHES_MS, () => pourChaqueOrganisation({}, (orgId) => planifierTachesPap(orgId)));
  } catch (e) {
    journal.error("[worker] tâches du porte-à-porte:", (e as Error).message);
  }

  // 0f) Parcours matériaux lot 5 : rappel « Donner des nouvelles à X » (une fois par jour, une fois par dossier).
  try {
    const { rappelsNouvelles } = await import("@/lib/materiaux/nouvelles");
    await espacer("poll:rappelsNouvelles", INTERVALLE_TACHES_MS, () => pourChaqueOrganisation({}, (orgId) => rappelsNouvelles(orgId)));
  } catch (e) {
    journal.error("[worker] rappels nouvelles:", (e as Error).message);
  }

  // 0f-bis) Soumission → signature : tâches d'APPEL (ouverte plusieurs fois, jamais ouverte, décision à obtenir) et
  // fermeture de celles dont la soumission n'est plus en jeu. Une fois par heure par organisation ; aucun message envoyé.
  try {
    const { suiviSignatures } = await import("@/lib/soumissions/a-signer");
    await espacer("poll:suiviSignatures", INTERVALLE_TACHES_MS, () => pourChaqueOrganisation({}, (orgId) => suiviSignatures(orgId)));
  } catch (e) {
    journal.error("[worker] suivi des signatures:", (e as Error).message);
  }

  // 0f-ter) Ménage des avis (tâches créées par le système) : ferme ceux d'un lead qui a avancé et les vieux (une fois par heure).
  try {
    const { menageAvis } = await import("@/lib/tableau-bord/avis");
    await espacer("poll:menageAvis", INTERVALLE_TACHES_MS, () => pourChaqueOrganisation({}, (orgId) => menageAvis(orgId)));
  } catch (e) {
    journal.error("[worker] ménage des avis:", (e as Error).message);
  }

  // 0f-quater) Configurateur 3D : lien envoyé sans choix depuis 5 jours → tâche pour l'admin (jamais d'envoi au client). Une fois par heure.
  try {
    const { relancesConfigurateurs } = await import("@/lib/configurateur-3d/serveur/flux");
    await espacer("poll:relancesConfigurateurs", INTERVALLE_TACHES_MS, () => pourChaqueOrganisation({}, (orgId) => relancesConfigurateurs(orgId)));
  } catch (e) {
    journal.error("[worker] relances des configurateurs:", (e as Error).message);
  }

  // 0g) Import bancaire quotidien (plan 20, poste local) : transactions des comptes reliés une fois par jour (opératrice).
  try {
    const { importBancaireQuotidien } = await import("@/lib/compta-chrome/import");
    await espacer("poll:importBancaireQuotidien", INTERVALLE_TACHES_MS, () => tacheOperatrice(() => importBancaireQuotidien()));
  } catch (e) {
    journal.error("[worker] import bancaire quotidien:", (e as Error).message);
  }

  // 0h) Virements clients : un job VIREMENTS_CLIENTS par créneau de 2 h en journée (Québec), par organisation qui a la
  // banque et au moins un compte bancaire (idempotent ; exécuté par le répartiteur, lib/banque/virements-clients.ts).
  try {
    const { planifierVirementsClients } = await import("@/lib/banque/virements-clients");
    await espacer("poll:planifierVirementsClients", INTERVALLE_TACHES_MS, () => pourChaqueOrganisation({}, (orgId) => planifierVirementsClients(orgId)));
  } catch (e) {
    journal.error("[worker] virements clients:", (e as Error).message);
  }

  // Les textos entrants arrivent par le webhook Twilio (/api/webhooks/twilio-sms), qui fait déjà
  // répondre l’IA des leads. Ce passage reste un filet : un entrant resté sans réponse est repris ici.
  // Moteur de leads par texto (Twilio de Exemple) : organisation opératrice seulement (R1).
  const { leads, summary } = await tacheOperatrice(() => filetLeads());

  // ─── Jobs dus : même répartiteur que /api/worker/jobs (réservation atomique, aucun doublon) ───
  const bilanJobs = await executerJobsDus(20);

  return NextResponse.json({ ok: true, leads: leads.length, summary, jobs: bilanJobs.details.length });
}

async function filetLeads() {
  const { orgId } = await prismaOrg();
  const leads = await candidatsFilet(orgId);

  const summary: { leadId: string; action?: string }[] = [];

  for (const lead of leads) {
    if (NO_AUTOREPLY.includes(lead.engagementStatus) && !(await assistantPeutReprendre(lead).catch(() => false))) continue;
    // Filet seulement : le webhook répond déjà ; on laisse 2 min avant de reprendre un texto sans réponse
    // (déjà filtré par la requête ; gardé comme contrôle, même règle que l'orchestrateur).
    if (!filetPeutReprendre({ direction: lead.direction, createdAt: new Date(lead.createdAt) })) continue;
    try {
      const r = await handleInboundMessage(lead.id);
      summary.push({ leadId: lead.id, action: r.action });
    } catch (e) {
      summary.push({ leadId: lead.id, action: `error:${(e as Error).message}` });
    }
  }

  return { leads, summary };
}
