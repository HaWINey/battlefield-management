/**
 * Quotas d'utilisation (module 13 §5, T13.4) : IA (R10), scraping (R11), courriels, textos, utilisateurs.
 * Compteurs par organisation et par période (CompteurUsage, jour ou mois de Québec), vérifiés AVANT l'appel payant.
 *
 * Limite nulle (plan OPERATEUR = Exemple, ou limite retirée) : AUCUN comptage, aucune vérification — le code d'avant,
 * sans requête de plus. Avec limite : réservation atomique (incrément puis contrôle ; dépassement → on rend l'unité
 * et QuotaDepasse, rien n'est fait).
 */
import { sqlOrg } from "@/lib/prisma";
import { journal } from "@/lib/journal";
import { partiesQuebec, instantQuebec } from "@/lib/fuseau-quebec";
import { getOrgId } from "@/lib/organisation/contexte";
import { droitsDe, FonctionNonIncluse } from "./droits";
import { QuotaDepasse } from "./erreurs";
import type { CleFonction, CleLimite } from "./fonctions";
import { urlApp } from "@/lib/config/url-app";

export { QuotaDepasse };

const deux = (n: number) => String(n).padStart(2, "0");

export type TypePeriode = "jour" | "mois" | "total";

/** Période « AAAA-MM-JJ » (jour), « AAAA-MM » (mois), heure de Québec, ou « total » (enveloppe cumulative, jamais remise à zéro). */
export function periode(type: TypePeriode, d = new Date()): string {
  if (type === "total") return "total";
  const p = partiesQuebec(d);
  return type === "jour" ? `${p.annee}-${deux(p.mois)}-${deux(p.jour)}` : `${p.annee}-${deux(p.mois)}`;
}

/** Début de la période suivante (minuit de Québec) ; enveloppe « total » : aucune (undefined). */
export function periodeSuivante(type: TypePeriode, d = new Date()): Date | undefined {
  if (type === "total") return undefined;
  const p = partiesQuebec(d);
  if (type === "mois") return p.mois === 12 ? instantQuebec(p.annee + 1, 1, 1, 0) : instantQuebec(p.annee, p.mois + 1, 1, 0);
  const midi = instantQuebec(p.annee, p.mois, p.jour, 12);
  const demain = partiesQuebec(new Date(midi.getTime() + 86_400_000));
  return instantQuebec(demain.annee, demain.mois, demain.jour, 0);
}

/** Compteurs : clé de compteur, limite associée et période. */
export const COMPTEURS = {
  "ia:appels": { limite: "iaAppelsParJour", periode: "jour", libelle: "appels IA aujourd'hui" },
  "scraping:requetes": { limite: "scrapingRequetesParJour", periode: "jour", libelle: "requêtes de scraping aujourd'hui" },
  courriels: { limite: "courrielsParJour", periode: "jour", libelle: "courriels aujourd'hui" },
  textos: { limite: "textosParMois", periode: "mois", libelle: "textos ce mois-ci" },
  "historique:pages": { limite: "historiquePages", periode: "total", libelle: "pages d'historique analysées par l'IA" },
} as const satisfies Record<string, { limite: CleLimite; periode: TypePeriode; libelle: string }>;
export type CleCompteur = keyof typeof COMPTEURS;

export async function lireCompteur(orgId: string, cle: CleCompteur, d = new Date()): Promise<number> {
  const per = periode(COMPTEURS[cle].periode, d);
  const r = await sqlOrg(orgId).$queryRaw<{ valeur: number }[]>`
    SELECT valeur FROM "CompteurUsage" WHERE "organizationId" = ${orgId} AND cle = ${cle} AND periode = ${per}`;
  return r[0]?.valeur ?? 0;
}

async function ajouter(orgId: string, cle: string, per: string, n: number): Promise<number> {
  const r = await sqlOrg(orgId).$queryRaw<{ valeur: number }[]>`
    INSERT INTO "CompteurUsage" ("organizationId", cle, periode, valeur, "majLe") VALUES (${orgId}, ${cle}, ${per}, ${n}, now())
    ON CONFLICT ("organizationId", cle, periode) DO UPDATE SET valeur = "CompteurUsage".valeur + ${n}, "majLe" = now()
    RETURNING valeur`;
  return r[0]?.valeur ?? n;
}

const MESSAGES: Record<CleCompteur, (limite: number) => string> = {
  "ia:appels": (l) => `Limite atteinte : ${l} appels IA par jour pour votre entreprise. Le compteur repart à minuit. Rien n'a été envoyé à l'IA.`,
  "scraping:requetes": (l) => `Limite atteinte : ${l} requêtes de recherche web par jour. Le compteur repart à minuit.`,
  courriels: (l) => `Limite atteinte : ${l} courriels par jour pour votre entreprise. Rien n'a été envoyé ; le compteur repart à minuit.`,
  textos: (l) => `Limite atteinte : ${l} textos ce mois-ci pour votre entreprise. Rien n'a été envoyé ; le compteur repart le 1er du mois.`,
  "historique:pages": (l) => `Enveloppe d'import atteinte : ${l} pages analysées. L'analyse est en pause ; rien n'est perdu, elle reprend quand l'enveloppe est rechargée.`,
};

/**
 * Réserve n unités du compteur pour l'organisation (active par défaut). Sans limite : rien (aucune requête).
 * Limite atteinte : QuotaDepasse (rien n'est compté).
 */
export async function reserver(cle: CleCompteur, n = 1, orgId?: string, d = new Date()): Promise<void> {
  const org = orgId ?? (await getOrgId());
  const def = COMPTEURS[cle];
  const limite = (await droitsDe(org)).limites[def.limite];
  if (limite === null) return;
  const per = periode(def.periode, d);
  const apres = await ajouter(org, cle, per, n);
  if (apres > limite) {
    await ajouter(org, cle, per, -n).catch((e) => journal.warn("[quotas] annulation de réservation impossible", e));
    throw new QuotaDepasse(MESSAGES[cle](limite), def.limite, periodeSuivante(def.periode, d));
  }
}

/** Rend n unités réservées (l'appel payant n'a pas eu lieu, ex. l'IA n'a pas répondu). Sans limite : rien. */
export async function rendre(cle: CleCompteur, n: number, orgId: string, d = new Date()): Promise<void> {
  const def = COMPTEURS[cle];
  if ((await droitsDe(orgId)).limites[def.limite] === null || !(n > 0)) return;
  await ajouter(orgId, cle, periode(def.periode, d), -n);
}

/**
 * Organisation active (sans session : l'opératrice, par getOrgId). Accès refusé (appartenance retirée, entreprise
 * suspendue en cours de session) : l'erreur remonte — jamais les droits illimités de Exemple par défaut.
 */
async function orgActiveOuOperatrice(): Promise<string> {
  return getOrgId();
}

// ─── IA (R10) ─────────────────────────────────────────────────────────────────

/** Coût IA du mois (USD) de l'organisation — AppSetting « ia:cout:AAAA-MM » (cumulé par lib/llm.ts, mois UTC). */
export async function coutIaMois(orgId: string, d = new Date()): Promise<number> {
  const mois = d.toISOString().slice(0, 7);
  const r = await sqlOrg(orgId).$queryRaw<{ value: string }[]>`
    SELECT value FROM "AppSetting" WHERE "organizationId" = ${orgId} AND key = ${`ia:cout:${mois}`}`;
  return Number(r[0]?.value) || 0;
}

/**
 * À appeler AVANT tout appel au modèle (lib/llm.ts) : fonction de l'outil incluse, budget du mois non atteint,
 * appel du jour réservé. Refus → FonctionNonIncluse ou QuotaDepasse, AUCUN appel n'est fait (aucun coût).
 */
export async function verifierAppelIa(fonction: CleFonction | null, d = new Date()): Promise<void> {
  const org = await orgActiveOuOperatrice();
  const droits = await droitsDe(org);
  if (fonction && !droits.features[fonction]) throw new FonctionNonIncluse(fonction);
  // Import de l'historique : SON enveloppe (cumulative), jamais le budget du mois ni les appels du jour (un gros import
  // ne doit pas mettre en pause la réceptionniste ou le chat de l'estimateur).
  if (fonction === "import_historique") return verifierEnveloppeHistorique(org, droits.limites.historiqueBudgetUsd, d);
  const budget = droits.limites.iaBudgetMensuelUsd;
  if (budget !== null && (await coutIaMois(org, d)) >= budget) {
    const mois = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
    throw new QuotaDepasse(
      `Budget IA du mois atteint (${budget} $ US) : les fonctions IA de votre entreprise sont en pause jusqu'au 1er du mois ou jusqu'à une hausse du budget. Rien n'a été envoyé à l'IA.`,
      "iaBudgetMensuelUsd",
      mois,
    );
  }
  await reserver("ia:appels", 1, org, d);
}

// ─── Import de l'historique : enveloppe IA séparée (cumulative) ─────────────────

/** Clé AppSetting du coût IA cumulé de l'import de l'historique (USD, toutes périodes). */
export const CLE_COUT_HISTORIQUE = "historique:cout";
/** Plafond technique d'appels IA par jour et par organisation pour l'import (contre les boucles), même sans limite. */
export const APPELS_HISTORIQUE_PAR_JOUR = 2000;

/** Coût IA cumulé de l'import de l'historique (USD). */
export async function coutHistorique(orgId: string): Promise<number> {
  const r = await sqlOrg(orgId).$queryRaw<{ value: string }[]>`
    SELECT value FROM "AppSetting" WHERE "organizationId" = ${orgId} AND key = ${CLE_COUT_HISTORIQUE}`;
  return Number(r[0]?.value) || 0;
}

async function verifierEnveloppeHistorique(org: string, budget: number | null, d: Date): Promise<void> {
  if (budget !== null && (await coutHistorique(org)) >= budget) {
    throw new QuotaDepasse(
      `Enveloppe IA de l'import atteinte (${budget} $ US) : l'analyse de l'historique est en pause. Rien n'est perdu ; elle reprend quand l'enveloppe est rechargée. Rien n'a été envoyé à l'IA.`,
      "historiqueBudgetUsd",
    );
  }
  const per = periode("jour", d);
  const apres = await ajouter(org, "historique:appels", per, 1);
  if (apres > APPELS_HISTORIQUE_PAR_JOUR) {
    await ajouter(org, "historique:appels", per, -1).catch((e) => journal.warn("[quotas] annulation de réservation impossible", e));
    throw new QuotaDepasse(`Plafond technique atteint : ${APPELS_HISTORIQUE_PAR_JOUR} appels IA d'import aujourd'hui. Reprise demain.`, "historiqueBudgetUsd", periodeSuivante("jour", d));
  }
}

/** Ajoute un coût à l'enveloppe de l'import (appelé par lib/llm.ts à la place du cumul du mois) et alerte à 80 / 100 %. */
export async function enregistrerCoutHistorique(orgId: string, coutUsd: number): Promise<void> {
  if (!(coutUsd > 0)) return;
  const r = await sqlOrg(orgId).$queryRaw<{ value: string }[]>`
    INSERT INTO "AppSetting" ("organizationId", key, value) VALUES (${orgId}, ${CLE_COUT_HISTORIQUE}, ${String(coutUsd)})
    ON CONFLICT ("organizationId", key) DO UPDATE SET value = (COALESCE(NULLIF("AppSetting".value, ''), '0')::numeric + ${coutUsd})::text
    RETURNING value`;
  const budget = (await droitsDe(orgId)).limites.historiqueBudgetUsd;
  if (budget === null || !(budget > 0)) return;
  const apres = Number(r[0]?.value) || 0;
  const avant = apres - coutUsd;
  const seuil = [100, 80].find((s) => avant < (budget * s) / 100 && apres >= (budget * s) / 100);
  if (!seuil) return;
  const texte = `Enveloppe IA de l'import de l'historique : ${seuil} % utilisé (${apres.toFixed(2)} $ US sur ${budget} $ US).`;
  await alerterEnveloppeHistorique(orgId, seuil, texte, `enveloppe IA à ${seuil} %`);
}

/** Lien de recharge dans la console de la plateforme (fiche de l'entreprise, onglet Historique). */
export const lienRechargeHistorique = (orgId: string) =>
  `${urlApp()}/admin/entreprises/${orgId}?onglet=historique`;

/** Texte « comment recharger » des alertes d'enveloppe envoyées aux administrateurs de l'entreprise. */
export const TEXTE_RECHARGE_HISTORIQUE =
  "Pour recharger l'enveloppe (pages ou $ d'IA) : répondez à ce courriel ou écrivez au soutien de Battlefield. La recharge se fait dans la console de la plateforme ; l'analyse en pause reprend alors d'elle-même.";

/**
 * Alerte d'enveloppe de l'import (80 % ou 100 %, pages ou $) : courriel aux administrateurs de l'entreprise, avec la
 * marche à suivre pour la RECHARGE, et avis à la plateforme avec le lien direct vers la recharge (console). Au mieux.
 */
export async function alerterEnveloppeHistorique(orgId: string, seuil: number, texte: string, sujet: string): Promise<void> {
  journal.warn(`[quotas] ${orgId} : ${texte}`);
  const suite = seuil >= 100
    ? "L'analyse de l'historique est en pause. Rien n'est perdu : elle reprend quand l'enveloppe est rechargée."
    : "Au-delà de l'enveloppe, l'analyse de l'historique se met en pause (rien n'est perdu).";
  await courrielAdmins(orgId, `Import de l'historique : ${sujet}`, [texte, suite, TEXTE_RECHARGE_HISTORIQUE]);
  const { alerterPlateforme } = await import("@/lib/notify-admin");
  await alerterPlateforme(`Import de l'historique (${orgId}) : ${texte} Recharger : ${lienRechargeHistorique(orgId)}`)
    .catch((e) => journal.warn("[quotas] avis de recharge à la plateforme impossible", e));
}

/** Après une réservation de pages : alerte 80 % / 100 % de l'enveloppe de pages quand le seuil vient d'être franchi. */
export async function alerterPagesHistorique(orgId: string, pagesReservees: number): Promise<void> {
  const limite = (await droitsDe(orgId)).limites.historiquePages;
  if (limite === null || !(limite > 0) || !(pagesReservees > 0)) return;
  const apres = await lireCompteur(orgId, "historique:pages");
  const avant = apres - pagesReservees;
  const seuil = [100, 80].find((x) => avant < (limite * x) / 100 && apres >= (limite * x) / 100);
  if (!seuil) return;
  await alerterEnveloppeHistorique(orgId, seuil, `Enveloppe de pages de l'import de l'historique : ${seuil} % utilisé (${apres} pages sur ${limite}).`, `enveloppe de pages à ${seuil} %`);
}

/**
 * Courriel de la PLATEFORME aux administrateurs actifs d'une organisation (alertes d'enveloppe, lot prêt à réviser).
 * Au mieux : un échec d'envoi est journalisé, jamais remonté (le traitement continue).
 */
export async function courrielAdmins(orgId: string, sujet: string, paragraphes: string[]): Promise<number> {
  const { prisma } = await import("@/lib/prisma");
  const admins = await prisma.membership.findMany({
    where: { organizationId: orgId, actif: true, role: "ADMIN", user: { active: true } },
    select: { user: { select: { email: true } } },
  });
  const { sendEmailPlateforme } = await import("@/lib/gmail");
  const echapper = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  let envoyes = 0;
  for (const a of admins) {
    if (!a.user.email) continue;
    await sendEmailPlateforme({
      to: a.user.email, subject: sujet, fromName: "Battlefield",
      text: `${paragraphes.join("\n\n")}\n\nBattlefield`,
      html: `${paragraphes.map((p) => `<p>${echapper(p)}</p>`).join("")}<p>Battlefield</p>`,
    }).then(() => envoyes++).catch((e) => journal.warn(`[quotas] courriel « ${sujet} » impossible`, e));
  }
  return envoyes;
}

/** État des deux enveloppes de l'import (devis, page de suivi). Limite null = aucune (Exemple). */
export async function enveloppesHistorique(orgId: string): Promise<{ pagesUtilisees: number; pagesLimite: number | null; coutUtiliseUsd: number; budgetUsd: number | null }> {
  const d = await droitsDe(orgId);
  const [pagesUtilisees, coutUtiliseUsd] = await Promise.all([lireCompteur(orgId, "historique:pages"), coutHistorique(orgId)]);
  return { pagesUtilisees, pagesLimite: d.limites.historiquePages, coutUtiliseUsd, budgetUsd: d.limites.historiqueBudgetUsd };
}

// ─── Scraping (R11), courriels, textos ───────────────────────────────────────

/** Avant une requête de scraping / recherche web : fonction incluse + requêtes du jour. */
export async function reserverScraping(fonction: CleFonction, n = 1): Promise<void> {
  const org = await orgActiveOuOperatrice();
  if (!(await droitsDe(org)).features[fonction]) throw new FonctionNonIncluse(fonction);
  await reserver("scraping:requetes", n, org);
}

/** Avant l'envoi d'un courriel par la boîte de l'organisation (orgId de l'expéditeur). */
export async function reserverCourriel(orgId: string): Promise<void> {
  await reserver("courriels", 1, orgId);
}

/** Avant l'envoi d'un texto : fonction `textos` + textos du mois. */
export async function reserverTexto(): Promise<void> {
  const org = await orgActiveOuOperatrice();
  if (!(await droitsDe(org)).features.textos) throw new FonctionNonIncluse("textos");
  await reserver("textos", 1, org);
}

// ─── Utilisateurs ───────────────────────────────────────────────────────────

/** Avant d'ajouter un membre actif : limite `utilisateurs` (membres actifs de l'organisation). */
export async function verifierPlaceUtilisateur(orgId: string): Promise<void> {
  const limite = (await droitsDe(orgId)).limites.utilisateurs;
  if (limite === null) return;
  const { prisma } = await import("@/lib/prisma");
  const n = await prisma.membership.count({ where: { organizationId: orgId, actif: true, user: { active: true } } });
  if (n >= limite) throw new QuotaDepasse(`Limite atteinte : ${limite} utilisateurs pour votre entreprise.`, "utilisateurs");
}

/**
 * R10 : alerte à 80 % (et à 100 %) du budget IA du mois, une fois par franchissement — appelée par
 * enregistrerCoutIa après le cumul. Sans budget (Exemple) : rien.
 */
export async function suivreBudgetIa(orgId: string, coutAjoute: number, d = new Date()): Promise<void> {
  const budget = (await droitsDe(orgId)).limites.iaBudgetMensuelUsd;
  if (budget === null || !(budget > 0)) return;
  const apres = await coutIaMois(orgId, d);
  const avant = apres - coutAjoute;
  const seuil = [100, 80].find((s) => avant < (budget * s) / 100 && apres >= (budget * s) / 100);
  if (!seuil) return;
  const { prisma } = await import("@/lib/prisma");
  const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { nom: true } });
  const texte = `Budget IA de ${org?.nom ?? orgId} : ${seuil} % utilisé (${apres.toFixed(2)} $ US sur ${budget} $ US ce mois-ci).`;
  journal.warn(`[quotas] ${texte}`);
  const admins = await prisma.membership.findMany({
    where: { organizationId: orgId, actif: true, role: "ADMIN", user: { active: true } },
    select: { user: { select: { email: true } } },
  });
  const { sendEmailPlateforme } = await import("@/lib/gmail");
  const suite = seuil >= 100 ? "Les fonctions IA sont en pause jusqu'au 1er du mois." : "Au-delà du budget, les fonctions IA sont mises en pause jusqu'au 1er du mois.";
  for (const a of admins) {
    if (!a.user.email) continue;
    await sendEmailPlateforme({ to: a.user.email, subject: `Budget IA : ${seuil} % utilisé`, text: `${texte}\n\n${suite}\n\nBattlefield`, html: `<p>${texte}</p><p>${suite}</p><p>Battlefield</p>`, fromName: "Battlefield" })
      .catch((e) => journal.warn("[quotas] courriel d'alerte IA impossible", e));
  }
}
