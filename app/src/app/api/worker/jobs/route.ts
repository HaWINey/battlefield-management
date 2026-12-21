import { journal } from "@/lib/journal";
import { NextResponse } from "next/server";
import { prismaOrg } from "@/lib/organisation/db";
import { executerJobsDus } from "@/lib/jobs/executer";
import { courrielsChatNonLus } from "@/lib/chat/courriel";
import { permisAutoQuotidien } from "@/lib/actions/permis";
import { scannerReponsesCourriel } from "@/lib/partenaires/reponses";
import { envoyerResumeMatin } from "@/lib/partenaires/resume-matin";
import { suivreSante } from "@/lib/notify-admin";
import { appelInterneValide } from "@/lib/securite/secret";
import { sommeParOrganisation, tacheOperatrice } from "@/lib/organisation/taches";
import { sommeParBoite } from "@/lib/courriel/boite";
import { uneSeuleFois } from "@/lib/jobs/verrou-periodique";
import { espacer } from "@/lib/jobs/espacement";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  if (!appelInterneValide(request)) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }

  // Jobs dus : réservation atomique + exécution (lib/jobs/executer.ts, partagé avec /poll).
  const bilan = await executerJobsDus(20);
  const processed = bilan.traites;

  // Tâches périodiques (L2B-40) : n8n (chaque minute) et le cron de l'hôte (minutes paires) appellent cette route à la
  // même seconde. Un seul appel les fait (verrou consultatif de Postgres) ; l'autre n'exécute que les jobs dus.
  let periodique: Awaited<ReturnType<typeof tachesPeriodiques>> | null = null;
  try {
    const r = await uneSeuleFois("jobs:periodique", () => tachesPeriodiques());
    if (r.fait) periodique = r.valeur;
  } catch (err) {
    journal.error("[jobs-worker] tâches périodiques :", (err as Error).message);
  }

  return NextResponse.json({ ok: true, processed, reportes: bilan.reportes, echecs: bilan.echecs, recuperes: bilan.recuperes, ...(periodique ?? { periodiqueSaute: true }) });
}

/** Archivage, après-RDV, chat, scanneurs Gmail, résumé, alertes, permis, stockage, CAPI, rattrapage Meta (sous verrou). */
async function tachesPeriodiques() {
  // Archivage auto : les leads terminés (PERDU / FINI) inactifs depuis plus de
  // 2 jours passent aux archives (archivedAt). updatedAt sert d'horloge — il est
  // mis à jour au dernier changement d'étape/édition du lead.
  // Étape 7 (T7.10) : module du CRM → un passage par organisation active.
  const seuilArchive = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
  // L10-09 : seuil de 2 jours → un passage toutes les 15 min suffit (avant : chaque minute, 2 déclencheurs).
  const archived = (await espacer("jobs:archivage", 15 * 60_000, () => sommeParOrganisation({}, async () => {
    const { count } = await (await prismaOrg()).db.lead.updateMany({
      where: {
        stage: { in: ["PERDU", "FINI"] },
        archivedAt: null,
        updatedAt: { lt: seuilArchive },
      },
      data: { archivedAt: new Date() },
    });
    return count;
  }))) ?? 0;

  // Après le RDV (L'admin, 2026-12-03) : « RDV booké » → « Soumission à faire » une heure après l'heure du RDV.
  let apresRdv = 0;
  try {
    const { avancerApresRdv } = await import("@/lib/leads/apres-rdv");
    apresRdv = await sommeParOrganisation({}, () => avancerApresRdv());
  } catch (err) {
    journal.error("[jobs-worker] après le RDV :", (err as Error).message);
  }
  // Chronomètres des leads (L4-08, L4-09) : cloche seulement, une fois par lead et par chronomètre, heures ouvrables.
  let chronometres = 0;
  try {
    const { alerterChronometres } = await import("@/lib/jobs/chronometres");
    chronometres = await sommeParOrganisation({}, () => alerterChronometres());
  } catch (err) {
    journal.error("[jobs-worker] chronomètres des leads :", (err as Error).message);
  }
  // Chat : un courriel par conversation non lue depuis 30 min (messages privés et mentions).
  let courrielsChat = 0;
  try {
    courrielsChat = await sommeParOrganisation({}, () => courrielsChatNonLus());
  } catch (err) {
    journal.error("[jobs-worker] courriels du chat :", err);
  }

  // Modules propres à Exemple (module 13 R1) : boîte info@, référencement, sous-traitants, résumé à l'admin,
  // alertes de prix (texto à l'admin), permis de la Ville → organisation opératrice SEULEMENT (tacheOperatrice).
  // Réponses des partenaires par courriel (boîte info@) : enregistrées sur la fiche, relances arrêtées, l'admin alerté.
  let reponsesPartenaires = 0;
  try {
    reponsesPartenaires = await tacheOperatrice(() => scannerReponsesCourriel());
    await suivreSante("gmail-lecture", true);
  } catch (err) {
    const msg = (err as Error).message;
    journal.error("[jobs-worker] réponses partenaires :", msg);
    await suivreSante("gmail-lecture", false, `Le CRM n'arrive plus à lire la boîte info@ : les réponses des partenaires ne sont pas vues. Erreur : ${msg.slice(0, 120)}`);
  }

  // Réponses des LEADS par courriel (2026-11-26, Valérie Essai) : jointes à la fiche, équipe alertée ; RDV à
  // annuler / déplacer → tâche HAUTE. Chaque organisation lit SA boîte (sommeParBoite). Rien n'est envoyé.
  let reponsesLeads = 0;
  try {
    const { scannerReponsesLeads } = await import("@/lib/leads/reponses-courriel");
    reponsesLeads = await sommeParBoite(() => scannerReponsesLeads());
  } catch (err) {
    journal.error("[jobs-worker] réponses des leads par courriel :", (err as Error).message);
  }

  // Réponses des sous-traitants à la demande de prix (curseur à part) : fiche + pièces jointes + IA.
  // Lecture GÉNÉRIQUE : chaque organisation lit SA boîte (opératrice + organisations qui ont connecté la leur) ;
  // sans demande de prix récente, aucun appel Gmail (lib/courriel/boite.ts, sommeParBoite).
  let reponsesSousTraitants = 0;
  try {
    const { scannerReponsesSousTraitants } = await import("@/lib/sous-traitants/reponses-prix");
    reponsesSousTraitants = await sommeParBoite(() => scannerReponsesSousTraitants());
  } catch (err) {
    journal.error("[jobs-worker] réponses sous-traitants :", (err as Error).message);
  }

  // Résumé du matin (courriel à l'admin, une fois par jour après 8 h, heure de Québec).
  let resumeMatin = false;
  try {
    resumeMatin = await tacheOperatrice(() => envoyerResumeMatin());
  } catch (err) {
    journal.error("[jobs-worker] résumé du matin :", (err as Error).message);
  }

  // Alertes de prix (R54) : une fois par jour, texto à l'admin pour les nouvelles hausses touchant une soumission non signée.
  void tacheOperatrice(() => import("@/lib/estimate/alertes-prix-serveur").then((m) => m.alertesPrixQuotidiennes())).catch((e) => journal.error("[jobs-worker] alertes de prix :", (e as Error).message));

  // Permis de la Ville de Québec (données ouvertes) : 1 import par jour après 4 h, en arrière-plan
  // (téléchargement ~17 Mo : ne retarde pas la réponse au cron). PERMIS_AUTO=false pour couper.
  void tacheOperatrice(() => permisAutoQuotidien()).catch((e) => journal.error("[jobs-worker] permis :", (e as Error).message));

  // Module 13 R9 : recalcul nocturne du stockage (après 3 h, une fois par jour) des organisations AVEC limite
  // (l'opératrice, sans limite, n'est pas parcourue). En arrière-plan : ne retarde pas la réponse au cron.
  void import("@/lib/acces/stockage").then((m) => m.recalculStockageNocturne()).catch((e) => journal.error("[jobs-worker] recalcul du stockage :", (e as Error).message));

  // Conversions API pour le CRM (lib/marketing/capi-crm.ts) : envoie à Meta les étapes des leads Meta en file
  // (MetaCapiLog). En arrière-plan : Meta lent ou en panne ne retarde jamais le worker (réessais dans la file).
  void import("@/lib/marketing/capi-crm").then((m) => m.envoyerFileCapi()).catch((e) => journal.error("[jobs-worker] CAPI CRM :", (e as Error).message));

  // Filet des leads Meta Lead Ads (lib/marketing/rattrapage-leads-meta.ts) : toutes les 15 min (réservation atomique
  // de la tranche dans le module), lit les leads des 72 dernières heures et importe ceux que le webhook a manqués.
  let leadsMetaRattrapes = 0;
  {
    try {
      const { rattraperLeadsMeta } = await import("@/lib/marketing/rattrapage-leads-meta");
      leadsMetaRattrapes = await rattraperLeadsMeta();
    } catch (err) {
      journal.error("[jobs-worker] rattrapage des leads Meta :", (err as Error).message);
    }
  }

  return { archived, apresRdv, chronometres, courrielsChat, reponsesPartenaires, reponsesLeads, reponsesSousTraitants, resumeMatin, leadsMetaRattrapes };
}
