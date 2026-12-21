import { ignorerErreur, journal } from "@/lib/journal";
import { exigerFonction, estFonctionNonIncluse } from "@/lib/acces/droits";
import { fonctionDeJob } from "@/lib/acces/fonctions";
import { estQuotaDepasse } from "@/lib/acces/erreurs";
/**
 * Répartiteur UNIQUE des ScheduledJob, appelé par /api/worker/jobs et /api/worker/poll.
 *
 * Cycle d'un job : PENDING → (réservation atomique) RUNNING → DONE | PENDING (reporté) | FAILED.
 * - Un handler qui renvoie « reporte » / « abandonne » s'est replanifié (ou annulé) lui-même.
 * - Une exception = nouvel essai différé (2, 4, 8, 16 min) ; au 5e échec → FAILED + alerte à l'admin.
 * - Type inconnu = FAILED + alerte (avant : marqué DONE sans rien faire, ex. NOTIF_CHANTIER perdues).
 */
import type { ScheduledJob } from "@prisma/client";
import { alerterBug } from "@/lib/notify-admin";
import { estBoiteAbsente } from "@/lib/courriel/boite";
import { IntegrationAbsente } from "@/lib/organisation/integrations";
import { estEnvoiRefuse } from "@/lib/envoi/erreurs";
import { estErreurTwilioDefinitive } from "@/lib/twilio";
import { traiterSuiviSoumission } from "@/lib/actions/soumission-followup";
import { traiterSuiviLead } from "@/lib/actions/lead-followup";
import { traiterSuiviPartenaire } from "@/lib/actions/partenaire-followup";
import { traiterRechercheCourriels } from "@/lib/actions/partenaires-web";
import { traiterRappelPaiement } from "@/lib/actions/paiement-rappel";
import { traiterCampagne } from "@/lib/actions/campagne";
import { traiterScrapeLeads, traiterEnrichLeads, traiterEnrichWebsites } from "@/lib/actions/scrape-leads";
import { handleNotifChantier, handleRappelRdv, handleRappelRdvClient, handleSendSms } from "./rappels";
import { echecJob, recupererJobsBloques, reporterJob, reserverJobsDus, terminerJob } from "./reservation";
import { avecOrganisation } from "@/lib/organisation/contexte";

/** Issue d'un handler. « reporte » / « abandonne » : le job ne doit pas être clos ici. */
export type IssueJob = string | void;
type Handler = (job: ScheduledJob) => Promise<IssueJob>;

const HANDLERS: Record<string, Handler> = {
  SEND_SMS: handleSendSms,
  // Texto / courriel au lead planifié à une date choisie (Conversations, connecteur Claude) — lib/conversations/envoi-lead.ts.
  ENVOI_PLANIFIE: async (job) => {
    const { traiterEnvoiPlanifie } = await import("@/lib/conversations/envoi-lead");
    return traiterEnvoiPlanifie(job);
  },
  RAPPEL_RDV: handleRappelRdv,
  RAPPEL_RDV_CLIENT: handleRappelRdvClient,
  // Rappel avant un appel prévu avec un partenaire ou un sous-traitant (chargé à la demande).
  RAPPEL_APPEL: async (job) => {
    const { traiterRappelAppel } = await import("@/lib/partenaires/rappel-appel");
    return traiterRappelAppel(job);
  },
  NOTIF_CHANTIER: handleNotifChantier,
  SUIVI_SOUMISSION: traiterSuiviSoumission,
  SUIVI_LEAD: traiterSuiviLead,
  // Photos et notes envoyées par le client sur Messenger / Instagram → fiche du lead (lib/leads/pieces-client.ts).
  RANGER_PIECES_CLIENT: async (job) => {
    const { traiterRangementMessagerie } = await import("@/lib/leads/pieces-client");
    return traiterRangementMessagerie(job);
  },
  SUIVI_PARTENAIRE: traiterSuiviPartenaire,
  ENRICH_PARTENAIRES: traiterRechercheCourriels,
  RAPPEL_PAIEMENT: traiterRappelPaiement,
  CAMPAGNE: traiterCampagne,
  SCRAPE_LEADS: traiterScrapeLeads,
  ENRICH_LEADS: traiterEnrichLeads,
  ENRICH_WEBSITES: traiterEnrichWebsites,
  // Chargés à la demande (modules lourds : IA partenaire, ententes).
  REPONSE_PARTENAIRE: async (job) => {
    const { traiterReponsePartenaire } = await import("@/lib/partenaires/agent");
    return traiterReponsePartenaire(job, { dejaReserve: true });
  },
  APRES_APPEL_PARTENAIRE: async (job) => {
    const { traiterApresAppel } = await import("@/lib/partenaires/entente");
    return traiterApresAppel(job);
  },
  // Relances légères : entente envoyée pas signée (J+5, J+12) et suivi de conversation (J+3), lib/partenaires/relances.ts.
  RELANCE_PARTENAIRE: async (job) => {
    const { traiterRelancePartenaire } = await import("@/lib/partenaires/relances");
    return traiterRelancePartenaire(job);
  },
  // Prix manquants de l'estimateur : recherche web par Claude Code sur le poste local (lib/estimate/prix-web-serveur.ts).
  PRIX_WEB: async (job) => {
    const { traiterRecherchePrix } = await import("@/lib/estimate/prix-web-serveur");
    return traiterRecherchePrix(job);
  },
  // Programme du lendemain publié dans le canal de chaque chantier (lib/projects/programme.ts).
  PROGRAMME_CHANTIER: async (job) => {
    const { traiterProgrammeChantier } = await import("@/lib/projects/programme");
    await traiterProgrammeChantier(job);
  },
  // Santé des projets (lib/projects/sante-taches.ts) : alertes de dépassement du matin + résumé du lundi.
  SANTE_PROJETS: async (job) => {
    const { traiterSanteProjets } = await import("@/lib/projects/sante-taches");
    await traiterSanteProjets(job);
  },
  // Filet de suivi des leads (phase 4 des relances, lib/leads/filet-suivi.ts) : une tâche par fiche qui traîne sans suivi.
  FILET_SUIVI: async () => {
    const { traiterFilet } = await import("@/lib/leads/filet-suivi");
    await traiterFilet();
    // Même passage quotidien : ménage de la cloche (notifications lues de plus de 60 jours).
    const { purgerNotifications } = await import("@/lib/notifications/cloche");
    await purgerNotifications().catch(() => 0);
  },
  // Camions et santé-sécurité (lib/flotte/quotidien.ts) : entretiens dus, rappel de la vérification hebdomadaire.
  FLOTTE: async (job) => {
    const { traiterFlotte } = await import("@/lib/flotte/quotidien");
    await traiterFlotte(job);
  },
  // Vidéothèque (lib/videotheque) : vidéos « avant les travaux » et « après les travaux » (passage du jour), et envoi
  // manuel reporté après les heures de silence.
  VIDEOS_PROJETS: async () => {
    const { traiterVideosProjets } = await import("@/lib/videotheque/serveur");
    await traiterVideosProjets();
  },
  ENVOI_VIDEO: async (job) => {
    const { traiterEnvoiVideo } = await import("@/lib/videotheque/serveur");
    await traiterEnvoiVideo(job);
  },
  // Module 16 — démarrage de projet : nouvel essai du courriel de confirmation, rappel interne du dépôt non reçu.
  COURRIEL_CONFIRMATION: async (job) => {
    const { traiterCourrielConfirmation } = await import("@/lib/projects/envoi-confirmation");
    await traiterCourrielConfirmation(job);
  },
  DEPOT_RAPPEL: async (job) => {
    const { traiterRappelDepot } = await import("@/lib/projects/depot");
    await traiterRappelDepot(job);
  },
  // Infolettre hebdo (lib/infolettre) : préparée le dimanche 18 h, envoyée le mardi 9 h sauf blocage.
  INFOLETTRE_PREPARER: async () => {
    const { preparerInfolettre } = await import("@/lib/infolettre/preparer");
    return preparerInfolettre();
  },
  INFOLETTRE_ENVOYER: async (job) => {
    const { envoyerInfolettre } = await import("@/lib/infolettre/envoyer");
    return envoyerInfolettre(job);
  },
  // Demande de prix aux sous-traitants (lib/sous-traitants) : courriels j0/j4/j10 + IA des réponses.
  DEMANDE_PRIX_ST: async (job) => {
    const { traiterDemandePrix } = await import("@/lib/sous-traitants/demande-prix");
    return traiterDemandePrix(job);
  },
  REPONSE_SOUS_TRAITANT: async (job) => {
    const { traiterReponseSt } = await import("@/lib/sous-traitants/agent-prix");
    return traiterReponseSt(job);
  },
  // « Votre soumission avance » demandé après 20 h : envoyé à 8 h (parcours matériaux lot 5).
  NOUVELLES_CLIENT: async (job) => {
    const { traiterNouvelles } = await import("@/lib/materiaux/nouvelles");
    return traiterNouvelles(job);
  },
  // Demande de prix d'UN projet (parcours matériaux lot 4) : courriel puis relance unique à J+3 ouvrables.
  PRIX_PROJET: async (job) => {
    const { traiterPrixProjet } = await import("@/lib/sous-traitants/prix-projet");
    return traiterPrixProjet(job);
  },
  // Import de l'historique (fonction import_historique) : extraction IA d'un lot, un document à la fois, se replanifie.
  EXTRACTION_HISTORIQUE: async (job) => {
    const { traiterExtractionHistorique } = await import("@/lib/historique/extraction");
    return traiterExtractionHistorique(job);
  },
  // Demande d'un lead structurée par l'IA (texte libre : courriel, texto, saisie) — lib/leads/structurer.ts.
  STRUCTURER_LEAD: async (job) => {
    const { traiterStructurerLead } = await import("@/lib/leads/structurer");
    return traiterStructurerLead(job);
  },
  // Cycle de vie d'une entreprise (module 13 R17) : seuls jobs exécutés pour une entreprise suspendue ou fermée
  // (TYPES_JOBS_CYCLE_DE_VIE, lib/jobs/reservation.ts). L'échéance de suppression ne supprime rien (avis à l'admin).
  EXPORT_ORGANISATION: async (job) => {
    const { traiterExportOrganisation } = await import("@/lib/organisation/export");
    return traiterExportOrganisation(job);
  },
  EXPIRATION_EXPORT: async (job) => {
    const { traiterExpirationExport } = await import("@/lib/organisation/export");
    return traiterExpirationExport(job);
  },
  // Porte-à-porte (plan 18) : purges Loi 25 et commissions dues, planifiées une fois par jour (lib/pap/taches.ts).
  PAP_PURGE: async () => {
    const { traiterPurgePap } = await import("@/lib/pap/taches");
    await traiterPurgePap();
  },
  PAP_COMMISSIONS_DUES: async () => {
    const { traiterCommissionsDues } = await import("@/lib/pap/taches");
    await traiterCommissionsDues();
  },
  ECHEANCE_SUPPRESSION: async (job) => {
    const { traiterEcheanceSuppression } = await import("@/lib/console/cycle");
    return traiterEcheanceSuppression(job);
  },
  // Portfolio (J3 configurateur) : lot « avant / 3D / après » dans les fichiers du projet (rendu sur la carte du serveur).
  PORTFOLIO_3D: async (job) => {
    const { traiterPortfolio } = await import("@/lib/configurateur-3d/serveur/portfolio");
    return traiterPortfolio(job);
  },
  // Scanner de factures (lib/scan/file.ts) : lecture IA d'un reçu de la file, dans l'organisation du job ; lots
  // étalés (quelques lectures par minute) pour ne pas retenir les autres jobs.
  SCAN_RECU: async (job) => {
    const { traiterJobScanRecu } = await import("@/lib/scan/file");
    return traiterJobScanRecu(job);
  },
  // Virements entrants associés aux clients (lib/banque/virements-clients.ts) : toutes les 2 h en journée + après un import.
  VIREMENTS_CLIENTS: async (job) => {
    const { traiterVirementsClients } = await import("@/lib/banque/virements-clients");
    return traiterVirementsClients(job);
  },
};

export const TYPES_JOBS = Object.keys(HANDLERS);

const NON_CLOS = new Set(["reporte", "abandonne"]);

export interface BilanJobs {
  traites: number;
  reportes: number;
  echecs: number;
  recuperes: number;
  details: { jobId: string; type: string; ok: boolean }[];
}

/**
 * Réserve et exécute les jobs dus. Sûr à appeler depuis plusieurs déclencheurs en parallèle.
 * Étape 7 (R8, T7.10) : la réservation est de la PLATEFORME (SQL brut, jobs de TOUTES les organisations,
 * même ordre et même FOR UPDATE SKIP LOCKED qu'avant) ; chaque handler s'exécute dans l'organisation
 * de SON job (avecOrganisation) : getOrgId() / prismaOrg() y renvoient job.organizationId.
 */
const RECUPERATION_MS = 60_000;
let derniereRecuperation = 0;

export async function executerJobsDus(max = 20): Promise<BilanJobs> {
  const bilan: BilanJobs = { traites: 0, reportes: 0, echecs: 0, recuperes: 0, details: [] };
  // L10-09 : la récupération des jobs RUNNING > 15 min n'a pas besoin de tourner à chaque passage (3 déclencheurs, jusqu'à
  // 4 passages par minute) : au plus une fois par minute et par processus. Réservation et ordre des jobs inchangés.
  const t = Date.now();
  if (t - derniereRecuperation >= RECUPERATION_MS || t < derniereRecuperation) {
    derniereRecuperation = t;
    bilan.recuperes = await recupererJobsBloques();
  }

  const jobs = await reserverJobsDus(max);
  for (const job of jobs) {
    const handler = HANDLERS[job.type];
    try {
      if (!handler) throw new Error(`type de job inconnu : ${job.type}`);
      // Module 13 R6 : fonction du job non incluse dans l'accès de son organisation → refusé (FAILED, sans réessai).
      const fonction = fonctionDeJob(job.type);
      if (fonction) await exigerFonction(job.organizationId, fonction);
      const issue = await avecOrganisation(job.organizationId, () => handler(job));
      const reporte = typeof issue === "string" && NON_CLOS.has(issue);
      await terminerJob(job.id, reporte);
      if (reporte) bilan.reportes++;
      else bilan.traites++;
      bilan.details.push({ jobId: job.id, type: job.type, ok: true });
    } catch (err) {
      // Module 13 : quota atteint (courriels du jour, textos du mois…) → reporté à la reprise de la limite, sans alerte.
      if (estQuotaDepasse(err)) {
        journal.warn(`[jobs] ${job.type} ${job.id} (${job.organizationId}) reporté : ${err.message}`);
        await reporterJob(job.id, err.reprendreLe ?? new Date(Date.now() + 3_600_000), err.message).catch((e) => journal.error(`[jobs] report de ${job.id} impossible :`, e));
        bilan.reportes++;
        bilan.details.push({ jobId: job.id, type: job.type, ok: true });
        continue;
      }
      bilan.echecs++;
      bilan.details.push({ jobId: job.id, type: job.type, ok: false });
      // Boîte courriel non connectée (organisation non opératrice) : configuration de l'entreprise, pas un bogue →
      // FAILED tout de suite (message clair dans _erreur), aucun réessai, aucune alerte à l'admin.
      // Refus de la garde d'envoi (L1-01 : désabonné, prix, lead archivé) : décision, pas un bogue → idem.
      // Refus Twilio définitif (L2B-43 : jeton refusé, numéro invalide, ligne fixe…) : réessayer ne change rien → idem.
      const twilio = estErreurTwilioDefinitive(err);
      const definitif = estBoiteAbsente(err) || estFonctionNonIncluse(err) || err instanceof IntegrationAbsente || estEnvoiRefuse(err) || twilio;
      if (definitif) journal.warn(`[jobs] ${job.type} ${job.id} (${job.organizationId}) : ${(err as Error).message}`);
      else journal.error(`[jobs] ${job.type} ${job.id} échoué :`, err);
      const { statut, essais } = await echecJob(job, err, new Date(), definitif).catch((e) => {
        journal.error(`[jobs] impossible d'enregistrer l'échec de ${job.id} :`, e);
        return { statut: "PENDING" as const, essais: 0 };
      });
      if (twilio) await signalerTwilio(job, err as { code: number; message: string }).catch(ignorerErreur("jobs"));
      if (statut === "FAILED" && !definitif) {
        const msg = (err instanceof Error ? err.message : String(err)).slice(0, 140);
        await alerterBug(`job-${job.type}`, `Tâche ${job.type} abandonnée après ${essais} échecs (job ${job.id}) : ${msg}`);
      }
    }
  }
  return bilan;
}

/**
 * L2B-43 — refus Twilio définitif : « texto non envoyé : … » sur la fiche du lead (si le job en porte un) et, pour un
 * jeton refusé (20003), UNE alerte claire à l'admin (anti-répétition de alerterBug : une par 6 h, toutes tâches confondues).
 * Un numéro invalide ou une ligne fixe n'alerte personne : c'est la fiche qui le montre.
 */
async function signalerTwilio(job: ScheduledJob, err: { code: number; message: string }): Promise<void> {
  if (err.code === 20003) {
    await alerterBug(
      `twilio-20003-${job.organizationId}`,
      `Jeton Twilio refusé (code 20003, entreprise ${job.organizationId}) : AUCUN texto ne part. Vérifie TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN (ou l'intégration Twilio de l'entreprise). Tâche ${job.type} ${job.id} abandonnée sans réessai.`,
    );
  }
  const leadId = (job.payload as Record<string, unknown> | null)?.leadId;
  if (typeof leadId !== "string" || !leadId) return;
  await avecOrganisation(job.organizationId, async () => {
    const { prismaOrg } = await import("@/lib/organisation/db");
    const { db, orgId } = await prismaOrg();
    await db.activity.create({ data: { organizationId: orgId, type: "AUTRE", leadId, contenu: `Texto non envoyé : ${err.message}`.slice(0, 500) } });
  });
}
