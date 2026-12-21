/**
 * Conversions API pour le CRM (Meta « Conversion Leads ») : Battlefield dit à Meta ce que deviennent les leads de ses
 * formulaires instantanés (contacté, RDV, soumission, gagné, perdu…) pour que Meta optimise sur la QUALITÉ des leads.
 *
 * Fonctionnement :
 *  - FILE : la table MetaCapiLog. Le déclencheur SQL `meta_capi_etape` (migration 20261121170000_meta_crm_capi) y
 *    ajoute une ligne EN_ATTENTE à la création d'un lead Meta (« Lead ») et à chaque changement d'étape ; aucun chemin
 *    du CRM ne peut l'oublier et rien n'attend Meta.
 *  - ENVOI : `envoyerFileCapi()` (worker des jobs, chaque passage) prend les lignes dues et les envoie UNE par UNE
 *    (journal exact par événement). Réessais 1, 5, 15, 60, 240 puis 720 min ; refus définitif (4xx) ou réessais
 *    épuisés = ECHEC + alerte à l'admin.
 *  - Format (doc Meta, vérifiée le 2026-11-21) : POST /<version>/<dataset>/events, action_source "system_generated",
 *    user_data.lead_id (nombre de 15 à 17 chiffres), custom_data { event_source: "crm", lead_event_source }.
 *    Meta n'accepte que les événements de 7 jours ou moins : plus vieux = IGNORE.
 *  - Interrupteur META_CAPI_ENABLED=true (défaut : coupé → les lignes restent EN_ATTENTE). META_CAPI_TEST_CODE = mode
 *    test (Events Manager → Tester les événements) : lignes marquées TEST, remises en file par `rattraperCapiCrm()`.
 *  - Le jeton n'est JAMAIS écrit dans le journal ni renvoyé (corps POST, réponse nettoyée par `sansJeton`).
 *
 * Organisation : seulement l'opératrice (dataset et jeton de Exemple dans .env) ; les lignes d'une autre entreprise
 * sont IGNORE (aucun envoi vers le dataset de Exemple).
 */
import { journal } from "@/lib/journal";
import { envoiBloque } from "@/lib/environnement";
import { GRAPH } from "@/lib/marketing/meta-graph";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";

/** Libellé envoyé à Meta pour chaque étape — MÊME table que public.meta_capi_nom_etape() (test qui compare). */
export const ETAPES_CAPI: Record<string, string> = {
  NOUVEAU: "Lead",
  CONTACTE: "Contacte",
  APPEL_SANS_REPONSE: "Appel_sans_reponse",
  RDV_BOOKE: "RDV_booke",
  SOUMISSION_A_FAIRE: "Soumission_a_faire",
  PROPOSITION_3D: "Proposition_3D",
  SOUMISSION: "Soumission",
  CORRECTION_SOUMISSION: "Correction_soumission",
  EN_ATTENTE: "En_attente",
  PAS_SUR: "Pas_sur",
  PLUS_TARD: "Plus_tard",
  A_RELANCER: "A_relancer",
  GAGNE: "Gagne",
  EN_COURS: "En_cours",
  FINI: "Fini",
  PERDU: "Perdu",
};

export const LEAD_EVENT_SOURCE = "Battlefield";
export const AGE_MAX_JOURS = 7;
export const ATTENTES_MIN = [1, 5, 15, 60, 240, 720];
const PAR_PASSAGE = 40;

export interface ConfigCapiCrm {
  actif: boolean;
  datasetId: string | null;
  token: string | null;
  testCode: string | null;
}

export function configCapiCrm(env: Record<string, string | undefined> = process.env): ConfigCapiCrm {
  const t = (k: string) => (env[k] ?? "").trim() || null;
  return {
    actif: (t("META_CAPI_ENABLED") ?? "").toLowerCase() === "true",
    datasetId: t("META_DATASET_ID") ?? t("META_PIXEL_ID"),
    token: t("META_CAPI_TOKEN") ?? t("META_SYSTEM_USER_TOKEN"),
    testCode: t("META_CAPI_TEST_CODE"),
  };
}

/** Prêt à envoyer (interrupteur + dataset + jeton) ? */
export const capiCrmActif = (env: Record<string, string | undefined> = process.env): boolean => {
  const c = configCapiCrm(env);
  return c.actif && Boolean(c.datasetId && c.token);
};

/** leadgen_id valide (Meta rejette l'événement sinon). */
export const leadIdValide = (id: string): boolean => /^\d{10,20}$/.test(id);

/**
 * Corps JSON de l'événement. lead_id est écrit comme NOMBRE (exemples de Meta) sans passer par un Number JavaScript :
 * 17 chiffres dépassent Number.MAX_SAFE_INTEGER et seraient arrondis.
 */
export function corpsEvenement(e: { eventName: string; eventTime: Date; metaLeadId: string }): string {
  if (!leadIdValide(e.metaLeadId)) throw new Error("lead_id invalide");
  const event = {
    event_name: e.eventName,
    event_time: Math.floor(e.eventTime.getTime() / 1000),
    action_source: "system_generated",
    user_data: { lead_id: "__LEAD_ID__" },
    custom_data: { event_source: "crm", lead_event_source: LEAD_EVENT_SOURCE },
  };
  return JSON.stringify([event]).replace('"__LEAD_ID__"', e.metaLeadId);
}

/** Retire toute trace du jeton d'un texte (réponse de Meta, message d'erreur). */
export function sansJeton(texte: string, token: string | null): string {
  let t = texte;
  if (token) t = t.split(token).join("***");
  return t.replace(/EAA[A-Za-z0-9]{20,}/g, "***").slice(0, 1000);
}

export type Decision =
  | { statut: "ENVOYE" | "TEST" }
  | { statut: "EN_ATTENTE"; dansMin: number }
  | { statut: "ECHEC" };

/** Que faire après une réponse (fonction pure, testée). status 0 = panne réseau. */
export function decider(status: number, essaisFaits: number, test: boolean): Decision {
  if (status >= 200 && status < 300) return { statut: test ? "TEST" : "ENVOYE" };
  const temporaire = status === 0 || status === 429 || status >= 500;
  if (temporaire && essaisFaits < ATTENTES_MIN.length) return { statut: "EN_ATTENTE", dansMin: ATTENTES_MIN[essaisFaits] };
  return { statut: "ECHEC" };
}

/**
 * Lead de l'outil de test des Lead Ads de Meta (« <test lead: dummy data for full_name> ») : jamais envoyé à la
 * Conversions API (règle permanente demandée par l'admin le 2026-11-21).
 */
export const estLeadDeTest = (titre: string | null | undefined): boolean => /^\s*<test lead/i.test(titre ?? "");

export const tropVieux = (eventTime: Date, maintenant: Date): boolean =>
  maintenant.getTime() - eventTime.getTime() > AGE_MAX_JOURS * 86_400_000;

interface LigneFile {
  id: string;
  leadId: string;
  organizationId: string;
  metaLeadId: string;
  eventName: string;
  eventTime: Date;
  essais: number;
}

/** Un passage du worker : envoie les événements dus. Ne lève jamais. Retourne le nombre d'événements acceptés. */
export async function envoyerFileCapi(maintenant = new Date()): Promise<number> {
  const cfg = configCapiCrm();
  if (!cfg.actif || !cfg.datasetId || !cfg.token) return 0;
  const { prismaPlateforme } = await import("@/lib/prisma");
  const db = prismaPlateforme;
  let lignes: LigneFile[];
  try {
    // Réservation atomique (deux déclencheurs du worker peuvent passer en même temps) : la ligne prise est repoussée
    // de 10 min ; si le serveur tombe pendant l'envoi, elle revient seule. « Lead » d'abord pour chaque lead.
    lignes = await db.$queryRaw<LigneFile[]>`
      UPDATE "MetaCapiLog" SET "prochainEssai" = now() + interval '10 minutes'
      WHERE id IN (
        SELECT id FROM "MetaCapiLog"
        WHERE statut = 'EN_ATTENTE' AND "prochainEssai" <= now()
        ORDER BY "eventTime", ("eventName" <> 'Lead')
        FOR UPDATE SKIP LOCKED LIMIT ${PAR_PASSAGE})
      RETURNING id, "leadId", "organizationId", "metaLeadId", "eventName", "eventTime", essais`;
  } catch (e) {
    journal.error("[capi-crm] lecture de la file :", (e as Error).message.slice(0, 200));
    return 0;
  }
  lignes.sort((a, b) => a.eventTime.getTime() - b.eventTime.getTime() || Number(b.eventName === "Lead") - Number(a.eventName === "Lead"));

  // Les tables d'organisation exigent l'organisation même sur le client plateforme (garde de lib/prisma.ts) :
  // lecture et journal par prismaPourOrg(…, organisation de la ligne).
  const { prismaPourOrg } = await import("@/lib/organisation/contexte");
  const titres = new Map<string, string>();
  for (const org of new Set(lignes.map((l) => l.organizationId))) {
    const ids = [...new Set(lignes.filter((l) => l.organizationId === org).map((l) => l.leadId))];
    const rows = await prismaPourOrg(db, org).lead.findMany({ where: { id: { in: ids } }, select: { id: true, title: true } }).catch((e: unknown) => {
      journal.error("[capi-crm] titres des leads :", (e as Error).message.slice(0, 160));
      return [];
    });
    for (const r of rows) titres.set(r.id, r.title);
  }

  let acceptes = 0;
  const echecs: string[] = [];
  for (const l of lignes) {
    const fin = (data: Record<string, unknown>) => prismaPourOrg(db, l.organizationId).metaCapiLog.update({ where: { id: l.id }, data }).catch((e: unknown) => journal.error("[capi-crm] journal :", (e as Error).message));
    if (l.organizationId !== ORG_OPERATEUR_ID) {
      await fin({ statut: "IGNORE", reponse: "Entreprise sans Conversions API pour le CRM (dataset de Exemple seulement)." });
      continue;
    }
    if (estLeadDeTest(titres.get(l.leadId))) {
      await fin({ statut: "IGNORE", reponse: "Lead de test Meta (« <test lead… ») : jamais envoyé." });
      continue;
    }
    if (tropVieux(l.eventTime, maintenant)) {
      await fin({ statut: "IGNORE", reponse: `Plus de ${AGE_MAX_JOURS} jours : Meta refuse les événements CRM plus vieux.` });
      continue;
    }
    if (!leadIdValide(l.metaLeadId)) {
      await fin({ statut: "IGNORE", reponse: "lead_id Meta invalide (Meta rejetterait l'événement)." });
      continue;
    }
    if (envoiBloque("meta", `CAPI CRM ${l.eventName}`)) {
      await fin({ statut: "IGNORE", reponse: "Hors production : aucun envoi réel." });
      continue;
    }
    const corps = new URLSearchParams({ data: corpsEvenement(l), access_token: cfg.token });
    if (cfg.testCode) corps.set("test_event_code", cfg.testCode);
    let status = 0;
    let reponse = "";
    try {
      const res = await fetch(`${GRAPH}/${cfg.datasetId}/events`, { method: "POST", body: corps, signal: AbortSignal.timeout(15_000), cache: "no-store" });
      status = res.status;
      reponse = await res.text();
    } catch (e) {
      reponse = `Panne réseau : ${(e as Error).message}`;
    }
    reponse = sansJeton(reponse, cfg.token);
    const essais = l.essais + 1;
    const d = decider(status, l.essais, Boolean(cfg.testCode));
    const commun = { essais, httpStatus: status || null, reponse, test: Boolean(cfg.testCode) };
    if (d.statut === "ENVOYE" || d.statut === "TEST") {
      acceptes++;
      await fin({ ...commun, statut: d.statut, envoyeAt: new Date() });
    } else if (d.statut === "EN_ATTENTE") {
      journal.warn("[capi-crm] réessai dans", d.dansMin, "min :", l.eventName, status, reponse.slice(0, 160));
      await fin({ ...commun, statut: "EN_ATTENTE", prochainEssai: new Date(maintenant.getTime() + d.dansMin * 60_000) });
    } else {
      journal.error("[capi-crm] refusé :", l.eventName, status, reponse.slice(0, 300));
      echecs.push(`${l.eventName} (HTTP ${status || "réseau"})`);
      await fin({ ...commun, statut: "ECHEC" });
    }
  }
  if (echecs.length) {
    const { alerterBug } = await import("@/lib/notify-admin");
    await alerterBug("capi-crm", `Meta a refusé ${echecs.length} événement(s) d'étape de lead : ${echecs.slice(0, 3).join(", ")}. Détail : CRM → Pubs → Envois à Meta.`);
  }
  return acceptes;
}

/**
 * Rattrapage UNIQUE (idempotent : une ligne par lead et par libellé) — leads Meta des 90 derniers jours :
 *  1. remet en file les événements envoyés en mode TEST (pour l'envoi réel, une fois le code de test retiré) ;
 *  2. ajoute « Lead » (moment = création + 1 s) et l'étape ACTUELLE (moment = dernière modification du lead ; le CRM
 *     ne garde pas l'historique des étapes d'avant) ;
 *  3. complète les champs Meta manquants (ensemble, formulaire) par une lecture Graph par lead.
 * Les événements de plus de 7 jours seront marqués IGNORE à l'envoi (règle de Meta) : le rapport les compte.
 */
export async function rattraperCapiCrm(maintenant = new Date()): Promise<{ leads: number; ajoutes: number; remisEnFile: number; tropVieux: number; completes: number }> {
  const { sqlOrg } = await import("@/lib/prisma");
  const db = sqlOrg(ORG_OPERATEUR_ID);
  const depuis = new Date(maintenant.getTime() - 90 * 86_400_000);
  const remisEnFile = await db.$executeRaw`
    UPDATE "MetaCapiLog" SET statut = 'EN_ATTENTE', test = false, essais = 0, "prochainEssai" = now(), origine = 'rattrapage'
    WHERE "organizationId" = ${ORG_OPERATEUR_ID} AND statut = 'TEST'`;
  const a1 = await db.$executeRaw`
    INSERT INTO "MetaCapiLog"(id, "organizationId", "leadId", "metaLeadId", stage, "eventName", "eventTime", origine)
    SELECT 'capi_' || md5(random()::text || l.id), l."organizationId", l.id, l."metaLeadId", 'NOUVEAU', 'Lead', l."createdAt" + interval '1 second', 'rattrapage'
    FROM "Lead" l WHERE l."organizationId" = ${ORG_OPERATEUR_ID} AND l."metaLeadId" IS NOT NULL AND l."createdAt" >= ${depuis}
    ON CONFLICT ("organizationId", "leadId", "eventName") DO NOTHING`;
  const a2 = await db.$executeRaw`
    INSERT INTO "MetaCapiLog"(id, "organizationId", "leadId", "metaLeadId", stage, "eventName", "eventTime", origine)
    SELECT 'capi_' || md5(random()::text || l.id || 'e'), l."organizationId", l.id, l."metaLeadId", l.stage::text,
           public.meta_capi_nom_etape(l.stage::text), greatest(l."updatedAt", l."createdAt" + interval '2 seconds'), 'rattrapage'
    FROM "Lead" l WHERE l."organizationId" = ${ORG_OPERATEUR_ID} AND l."metaLeadId" IS NOT NULL AND l."createdAt" >= ${depuis}
      AND l.stage::text <> 'NOUVEAU'
    ON CONFLICT ("organizationId", "leadId", "eventName") DO NOTHING`;
  const [{ n: leads }] = await db.$queryRaw<{ n: number }[]>`
    SELECT count(*)::int AS n FROM "Lead" WHERE "organizationId" = ${ORG_OPERATEUR_ID} AND "metaLeadId" IS NOT NULL AND "createdAt" >= ${depuis}`;
  const limite = new Date(maintenant.getTime() - AGE_MAX_JOURS * 86_400_000);
  const [{ n: vieux }] = await db.$queryRaw<{ n: number }[]>`
    SELECT count(*)::int AS n FROM "MetaCapiLog" WHERE "organizationId" = ${ORG_OPERATEUR_ID} AND statut = 'EN_ATTENTE' AND "eventTime" < ${limite}`;

  // Champs Meta manquants (leads importés avant le 2026-11-21 : ni ensemble ni nom de formulaire).
  let completes = 0;
  const { avecOrganisation } = await import("@/lib/organisation/contexte");
  completes = await avecOrganisation(ORG_OPERATEUR_ID, async () => {
    const { prismaOrg } = await import("@/lib/organisation/db");
    const { fetchMetaLead, nomFormulaireMeta } = await import("@/lib/marketing/meta-ads");
    const { db: dbo } = await prismaOrg();
    const aCompleter = await dbo.lead.findMany({
      where: { metaLeadId: { not: null }, createdAt: { gte: depuis }, OR: [{ metaFormName: null }, { metaAdsetId: null }] },
      select: { id: true, metaLeadId: true, metaFormId: true },
      take: 60,
    });
    let n = 0;
    for (const l of aCompleter) {
      try {
        const m = await fetchMetaLead(l.metaLeadId!);
        const formId = m.form_id ?? l.metaFormId;
        await dbo.lead.update({
          where: { id: l.id },
          data: {
            metaAdId: m.ad_id ?? undefined, metaAdName: m.ad_name ?? undefined, metaAdsetId: m.adset_id ?? undefined,
            metaCampaignId: m.campaign_id ?? undefined, metaCampaignName: m.campaign_name ?? undefined,
            metaFormId: formId ?? undefined, metaFormName: (await nomFormulaireMeta(formId)) ?? undefined,
          },
        });
        n++;
      } catch (e) {
        journal.warn("[capi-crm] champs Meta non complétés :", l.id, (e as Error).message.slice(0, 160));
      }
    }
    return n;
  });
  return { leads, ajoutes: a1 + a2, remisEnFile, tropVieux: vieux, completes };
}
