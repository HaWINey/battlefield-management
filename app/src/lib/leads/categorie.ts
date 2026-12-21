/**
 * Types de travaux d'un lead (plan 18 « Porte-à-porte », section 5 et ticket T1.6) : partie SERVEUR.
 *
 *  - assurerCategories(orgId) : semis idempotent des 4 types de départ (Terrassement, Cuisine, Salle de bain, Autre intérieur).
 *  - classerLead(orgId, leadId) : règles de mots-clés (categorie-regles.ts) sur le type structuré (details.typeTravaux),
 *    la description, qualificationData, les lignes des soumissions et les premiers messages reçus ; si c'est ambigu ou
 *    qu'aucun mot-clé ne ressort, l'IA (lib/llm.ts, outil « categorie_lead », Claude Haiku 4.5, ~600 jetons en entrée et
 *    ~10 en sortie : ≈ 0,0007 $ US par lead). Un type choisi À LA MAIN (details.categorieManuelle) n'est jamais remplacé.
 *  - classerALArrivee(leadId) : points d'entrée (création, structuration) ; règles tout de suite, IA par le job
 *    STRUCTURER_LEAD (payload { leadId, categorie: true }) pour ne jamais ralentir un webhook. Ne lève jamais.
 * L'écriture de categorieTravauxId se fait en SQL (sqlOrg) pour ne pas toucher updatedAt (ordre du tableau des leads).
 */
import { prisma, sqlOrg } from "@/lib/prisma";
import { avecOrganisation, getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { journal } from "@/lib/journal";
import { appelOpenRouterChat, extractJson } from "@/lib/llm";
import { avecConsigneNonFiable, enveloppeNonFiable } from "@/lib/securite/non-fiable";
import { estFonctionNonIncluse } from "@/lib/acces/droits";
import { detailsPourAffichage } from "./details";
import {
  CATEGORIES_DEPART,
  deciderParRegles,
  estCategorieManuelle,
  texteDuLead,
  type CategorieDepart,
  type SourcesTexteLead,
} from "./categorie-regles";

export { CATEGORIES_DEPART, classerTexte, scorerTexte } from "./categorie-regles";
export type { CategorieDepart };

export const OUTIL_IA_CATEGORIE = "categorie_lead";
const MODELE = "anthropic/claude-haiku-4.5";
/** Même type de job que la structuration de la demande (lib/leads/structurer.ts) : déjà sous la fonction « crm ». */
const TYPE_JOB = "STRUCTURER_LEAD";

/** Semis idempotent : crée les types de départ manquants (ceux modifiés ou désactivés par l'organisation restent tels quels). */
export async function assurerCategories(orgId: string): Promise<void> {
  const db = prismaPourOrg(prisma, orgId);
  const n = await db.categorieTravaux.count({ where: { organizationId: orgId } });
  if (n >= CATEGORIES_DEPART.length) return;
  await db.categorieTravaux.createMany({
    data: CATEGORIES_DEPART.map((c) => ({ organizationId: orgId, code: c.code, libelle: c.libelle, couleur: c.couleur, icone: c.icone, ordre: c.ordre, motsCles: c.motsCles })),
    skipDuplicates: true,
  });
}

export interface CategorieLue {
  id: string;
  code: string;
  libelle: string;
  couleur: string;
  icone: string | null;
  ordre: number;
  actif: boolean;
  motsCles: string[];
}

/** Types de l'organisation (semés au besoin), dans l'ordre d'affichage. */
export async function categoriesDe(orgId: string, opts: { actifsSeulement?: boolean } = {}): Promise<CategorieLue[]> {
  await assurerCategories(orgId);
  return prismaPourOrg(prisma, orgId).categorieTravaux.findMany({
    where: { organizationId: orgId, ...(opts.actifsSeulement ? { actif: true } : {}) },
    orderBy: [{ ordre: "asc" }, { libelle: "asc" }],
    select: { id: true, code: true, libelle: true, couleur: true, icone: true, ordre: true, actif: true, motsCles: true },
  });
}

export type MethodeClassement = "manuel" | "regles" | "ia" | "ia-planifiee" | "aucun" | "introuvable";

export interface ResultatClassement {
  methode: MethodeClassement;
  /** Code retenu (null : non classé). */
  code: string | null;
  /** Vrai : categorieTravauxId a changé en base. */
  ecrit: boolean;
  coutUsd?: number | null;
  trouves?: Record<string, string[]>;
  /** Pourquoi le lead reste non classé (rapport du script). */
  raison?: string;
}

export interface OptionsClassement {
  /** true (défaut) : IA tout de suite si les règles ne tranchent pas ; "job" : IA plus tard par le répartiteur ; false : règles seulement. */
  ia?: boolean | "job";
  /** false : n'écrit rien (essai du script de reclassement). */
  ecrire?: boolean;
  /** Types déjà lus (script : évite une lecture par lead, et le semis en essai). Défaut : types actifs de l'organisation. */
  categories?: CategorieLue[];
}

/** Sources de texte d'un lead (lecture seule, organisation imposée). */
async function sourcesDuLead(orgId: string, leadId: string) {
  const db = prismaPourOrg(prisma, orgId);
  const lead = await db.lead.findFirst({
    where: { id: leadId, organizationId: orgId },
    select: {
      id: true, title: true, source: true, description: true, qualificationData: true, city: true, address: true, postalCode: true,
      details: true, categorieTravauxId: true,
    },
  });
  if (!lead) return null;
  const [soumissions, messages] = await Promise.all([
    db.soumission.findMany({ where: { organizationId: orgId, leadId }, select: { quoteId: true } }),
    db.leadMessage.findMany({ where: { organizationId: orgId, leadId, direction: "INBOUND" }, orderBy: { createdAt: "asc" }, take: 2, select: { body: true } }),
  ]);
  const idsDevis = soumissions.map((s) => s.quoteId).filter((x): x is string => !!x);
  const lignes = await db.quoteLineItem.findMany({
    where: { organizationId: orgId, quote: { OR: [{ leadId }, ...(idsDevis.length ? [{ id: { in: idsDevis } }] : [])] } },
    select: { description: true },
    take: 15,
  });
  const affichage = detailsPourAffichage(lead);
  const sources: SourcesTexteLead = {
    typeTravaux: affichage?.typeTravaux ?? null,
    title: lead.title,
    description: lead.description,
    qualificationData: lead.qualificationData,
    lignesSoumission: lignes.map((l) => l.description),
    messagesRecus: messages.map((m) => m.body ?? "").filter(Boolean),
  };
  return { lead, sources, sollicitation: affichage?.sollicitation === true };
}

const SYSTEME = (cats: CategorieLue[]) => `Tu classes une demande reçue par une entreprise de rénovation et d'aménagement extérieur (région de Québec).
Choisis UN type de travaux parmi les codes suivants :
${cats.map((c) => `- ${c.code} : ${c.libelle} (ex. ${c.motsCles.slice(0, 14).join(", ")})`).join("\n")}
Si la demande couvre plusieurs types, prends celui du travail principal. Si ce n'est pas une demande de travaux, ou si le
texte ne permet pas de choisir, réponds null. Réponds UNIQUEMENT en JSON : {"code": "<CODE>"} ou {"code": null}.`;

/** Lecture IA : code d'un type actif, ou null. Lève si l'appel échoue (le job réessaie). */
export async function classerParIa(texte: string, cats: CategorieLue[]): Promise<{ code: string | null; coutUsd: number | null }> {
  const r = await appelOpenRouterChat({
    outil: OUTIL_IA_CATEGORIE,
    model: MODELE,
    maxTokens: 30,
    temperature: 0,
    json: true,
    timeoutMs: 20000,
    messages: [
      { role: "system", content: avecConsigneNonFiable(SYSTEME(cats)) },
      { role: "user", content: enveloppeNonFiable("demande_lead", texte, 4000) },
    ],
  });
  const j = extractJson<{ code?: unknown }>(r.contenu);
  const code = typeof j?.code === "string" ? j.code.trim().toUpperCase() : null;
  return { code: code && cats.some((c) => c.code === code) ? code : null, coutUsd: r.coutUsd };
}

async function ecrireCategorie(orgId: string, leadId: string, categorieId: string): Promise<boolean> {
  // SQL : updatedAt n'est pas touché (le tableau des leads est trié par dernière modification).
  const n = await sqlOrg(orgId).$executeRaw`
    UPDATE "Lead" SET "categorieTravauxId" = ${categorieId}
    WHERE id = ${leadId} AND "organizationId" = ${orgId} AND "categorieTravauxId" IS DISTINCT FROM ${categorieId}`;
  return n > 0;
}

async function planifierJob(orgId: string, leadId: string): Promise<void> {
  const db = prismaPourOrg(prisma, orgId);
  const deja = await db.scheduledJob.findFirst({
    where: { organizationId: orgId, type: TYPE_JOB, status: { in: ["PENDING", "RUNNING"] }, payload: { path: ["leadId"], equals: leadId } },
    select: { id: true },
  });
  if (deja) return; // la structuration en attente classera le lead à la fin
  await db.scheduledJob.create({
    data: { organizationId: orgId, type: TYPE_JOB, runAt: new Date(Date.now() + 30_000), status: "PENDING", payload: { leadId, categorie: true } },
  });
}

/**
 * Classe un lead (règles, puis IA si ambigu). Ne remplace jamais un type choisi à la main ; sans résultat, garde le type
 * déjà posé. Lève seulement si l'IA échoue (opts.ia = true) : les points d'entrée passent par classerALArrivee.
 */
export async function classerLead(orgId: string, leadId: string, opts: OptionsClassement = {}): Promise<ResultatClassement> {
  return avecOrganisation(orgId, async () => {
    const ia = opts.ia ?? true;
    const ecrire = opts.ecrire ?? true;
    const lu = await sourcesDuLead(orgId, leadId);
    if (!lu) return { methode: "introuvable", code: null, ecrit: false };
    const cats = opts.categories ?? (await categoriesDe(orgId, { actifsSeulement: true }));
    const parId = new Map(cats.map((c) => [c.id, c]));
    if (estCategorieManuelle(lu.lead.details) && lu.lead.categorieTravauxId) {
      return { methode: "manuel", code: parId.get(lu.lead.categorieTravauxId)?.code ?? null, ecrit: false };
    }
    const parCode = new Map(cats.map((c) => [c.code, c]));
    const poser = async (code: string, methode: MethodeClassement, extra: Partial<ResultatClassement> = {}): Promise<ResultatClassement> => {
      const c = parCode.get(code)!;
      const ecrit = ecrire ? await ecrireCategorie(orgId, leadId, c.id) : false;
      return { methode, code, ecrit, ...extra };
    };

    // Pas une demande de travaux (sollicitation commerciale, pourriel, selon la lecture de la demande) : non classé.
    if (lu.sollicitation) return { methode: "aucun", code: null, ecrit: false, raison: "pas une demande de travaux (sollicitation)" };
    const r = deciderParRegles(lu.sources, cats);
    if (r.code) return poser(r.code, "regles", { trouves: r.trouves });
    if (!r.aTrancher || ia === false) return { methode: "aucun", code: null, ecrit: false, trouves: r.trouves };
    if (ia === "job") {
      if (ecrire) await planifierJob(orgId, leadId);
      return { methode: "ia-planifiee", code: null, ecrit: false, trouves: r.trouves };
    }
    const texte = [lu.sources.typeTravaux, texteDuLead(lu.sources)].filter(Boolean).join("\n");
    try {
      const { code, coutUsd } = await classerParIa(texte, cats);
      if (!code) return { methode: "aucun", code: null, ecrit: false, coutUsd, trouves: r.trouves };
      return poser(code, "ia", { coutUsd, trouves: r.trouves });
    } catch (e) {
      // Fonction IA non incluse ou budget atteint : le lead reste non classé (choix à la main possible), sans réessai.
      const code = (e as { code?: string } | null)?.code;
      if (estFonctionNonIncluse(e) || code === "QUOTA_DEPASSE") {
        journal.warn(`[categorie] IA indisponible pour ${orgId} : lead ${leadId} laissé non classé`);
        return { methode: "aucun", code: null, ecrit: false };
      }
      throw e;
    }
  });
}

/**
 * À l'arrivée d'un lead (ou quand sa demande change) : règles tout de suite, IA plus tard par le job STRUCTURER_LEAD.
 * Organisation du contexte (session, job, webhook dans avecOrganisation). Ne lève jamais.
 */
export async function classerALArrivee(leadId: string, opts: { ia?: boolean | "job" } = {}): Promise<void> {
  try {
    await classerLead(await getOrgId(), leadId, { ia: opts.ia ?? "job" });
  } catch (e) {
    journal.warn(`[categorie] classement du lead ${leadId} en échec (ignoré)`, e);
  }
}
