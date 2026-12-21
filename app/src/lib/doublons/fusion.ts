/**
 * Fusion de doublons (2026-12-02) : la fiche « absorbée » disparaît et TOUT ce qui pointait vers elle passe à la fiche
 * gardée. La liste des liens est lue dans la base (clés étrangères vers "Client" ou "Lead") : une table ajoutée plus tard
 * suit sans changer ce code. Une seule transaction : tout passe ou rien ne change (ex. conflit d'unicité → erreur claire).
 * Rien n'est envoyé à personne.
 */
import { Prisma, type LeadStage } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { journal } from "@/lib/journal";
import { leadStageOrder } from "@/lib/labels";

type Res = { ok: true; deplaces: number; tables: string[] } | { ok: false; error: string };
type Tx = Prisma.TransactionClient;

/** Colonnes (table, colonne) qui référencent l'id de la table cible par une clé étrangère d'une seule colonne. */
async function liens(tx: Tx, table: "Client" | "Lead"): Promise<{ tab: string; col: string }[]> {
  return tx.$queryRaw<{ tab: string; col: string }[]>`
    SELECT c.conrelid::regclass::text AS tab, a.attname AS col
    FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
    WHERE c.contype = 'f' AND c.confrelid = ${`"${table}"`}::regclass AND array_length(c.conkey, 1) = 1`;
}

/** Valeur gardée : celle de la fiche gardée, sinon celle de l'absorbée (champ vide comblé). Code pur. */
export function combler<T extends Record<string, unknown>>(garde: T, absorbe: T, champs: (keyof T)[]): Partial<T> {
  const r: Partial<T> = {};
  for (const c of champs) {
    const g = garde[c], a = absorbe[c];
    if ((g === null || g === undefined || g === "") && a !== null && a !== undefined && a !== "") r[c] = a;
  }
  return r;
}

/**
 * Étape de la fiche gardée après une fusion (L2A-03) : la plus avancée des deux selon l'ordre du tableau, mais jamais
 * « Perdu » si l'autre fiche est vivante. Code pur.
 */
export function etapeApresFusion(garde: LeadStage, absorbe: LeadStage): LeadStage {
  if (garde === "PERDU") return absorbe;
  if (absorbe === "PERDU") return garde;
  return leadStageOrder.indexOf(absorbe) > leadStageOrder.indexOf(garde) ? absorbe : garde;
}

/** Colonnes de la pub Meta d'origine, reprises EN BLOC (jamais un mélange de deux pubs). */
const CHAMPS_PUB_META = ["metaAdId", "metaAdName", "metaAdsetId", "metaCampaignId", "metaCampaignName", "metaFormId", "metaFormName"] as const;

type FicheMeta = { metaLeadId: string | null; qualificationData: unknown } & Partial<Record<(typeof CHAMPS_PUB_META)[number], string | null>>;

/**
 * Attribution Meta après une fusion (L2A-03), code pur. `metaLeadId` est unique en base : la fiche gardée prend celui
 * de l'absorbée si elle n'en a pas (l'absorbée doit être vidée AVANT, dans la transaction) ; si les deux en ont, celui
 * de l'absorbée va dans qualificationData.meta_leadgen_ids_fusionnes (même règle que lead-ads-import.ts), comme les
 * leadgen déjà fusionnés de l'absorbée. La pub d'origine est reprise en bloc si la fiche gardée n'en a pas.
 */
export function metaApresFusion(g: FicheMeta, a: FicheMeta): { data: Record<string, unknown>; viderAbsorbee: boolean } {
  const data: Record<string, unknown> = {};
  if (!g.metaAdId && a.metaAdId) for (const c of CHAMPS_PUB_META) data[c] = a[c] ?? null;
  const qg = g.qualificationData && typeof g.qualificationData === "object" && !Array.isArray(g.qualificationData) ? (g.qualificationData as Record<string, unknown>) : null;
  const qa = a.qualificationData && typeof a.qualificationData === "object" && !Array.isArray(a.qualificationData) ? (a.qualificationData as Record<string, unknown>) : null;
  const liste = (q: Record<string, unknown> | null) => (Array.isArray(q?.meta_leadgen_ids_fusionnes) ? (q!.meta_leadgen_ids_fusionnes as string[]) : []);
  // Demande structurée : celle de l'absorbée si la fiche gardée n'en a aucune.
  const base = qg && Object.keys(qg).length > 0 ? qg : qa;
  const ids = [...liste(qg), ...liste(qa)];
  let viderAbsorbee = false;
  if (a.metaLeadId) {
    viderAbsorbee = true;
    if (!g.metaLeadId) data.metaLeadId = a.metaLeadId;
    else ids.push(a.metaLeadId);
  }
  const uniques = [...new Set(ids)].filter((x) => x && x !== (data.metaLeadId ?? g.metaLeadId));
  if (base !== qg || uniques.length !== liste(qg).length) {
    data.qualificationData = { ...(base ?? {}), ...(uniques.length ? { meta_leadgen_ids_fusionnes: uniques } : {}) };
  }
  return { data, viderAbsorbee };
}

/** Jobs de la fiche absorbée qui suivent la fiche gardée (L2A-03) : les rappels du RDV, qui reste au dossier. */
const JOBS_REPRIS_A_LA_FUSION = ["RAPPEL_RDV"];

async function deplacer(tx: Tx, table: "Client" | "Lead", garder: string, absorber: string): Promise<{ n: number; tables: string[] }> {
  let n = 0; const tables: string[] = [];
  for (const { tab, col } of await liens(tx, table)) {
    // Identifiants lus du catalogue de Postgres (pas d'une saisie) ; valeurs en paramètres.
    const k = await tx.$executeRawUnsafe(`UPDATE ${tab} SET "${col.replace(/"/g, "")}" = $1 WHERE "${col.replace(/"/g, "")}" = $2`, garder, absorber);
    if (k > 0) { n += k; tables.push(`${tab.replace(/"/g, "")}.${col} (${k})`); }
  }
  return { n, tables };
}

function erreurLisible(e: unknown): string {
  const m = (e as Error).message ?? String(e);
  const t = /relation "([^"]+)"|on table "([^"]+)"|Key \(([^)]+)\)/.exec(m);
  if (/duplicate key|unique/i.test(m)) return `Fusion impossible : les deux fiches ont chacune un élément qui ne peut exister qu'une fois${t ? ` (${t[1] ?? t[2] ?? t[3]})` : ""}. Rien n'a été changé.`;
  return `Fusion impossible : ${m.slice(0, 200)}. Rien n'a été changé.`;
}

export async function fusionnerClients(garderId: string, absorberId: string): Promise<Res> {
  if (!garderId || !absorberId || garderId === absorberId) return { ok: false, error: "Choisis deux fiches différentes." };
  const { db, orgId } = await prismaOrg();
  const [g, a] = await Promise.all([db.client.findFirst({ where: { id: garderId } }), db.client.findFirst({ where: { id: absorberId } })]);
  if (!g || !a) return { ok: false, error: "Client introuvable." };
  // L2B-08 : RDV de l'absorbée repris (la gardée n'en a pas) → ses rappels 24 h / 2 h sont replanifiés sur la gardée.
  const rdvRepris = !g.rdvAt && a.rdvAt ? a.rdvAt : null;
  try {
    const r = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.org_id', ${orgId}, true)`;
      const d = await deplacer(tx, "Client", g.id, a.id);
      // Rappels de RDV planifiés de la fiche absorbée : annulés (ils visaient une fiche qui disparaît).
      await tx.$executeRaw`UPDATE "ScheduledJob" SET status = 'CANCELLED' WHERE status = 'PENDING' AND type = 'RAPPEL_RDV_CLIENT' AND payload->>'clientId' = ${a.id}`;
      const complement = combler(g as Record<string, unknown>, a as Record<string, unknown>, ["email", "phone", "address", "city", "postalCode", "assignedToId", "rdvAt"]);
      const notes = a.notes?.trim() && a.notes.trim() !== g.notes?.trim() ? [g.notes?.trim(), `[Fusionné de « ${a.name} »] ${a.notes.trim()}`].filter(Boolean).join("\n\n") : undefined;
      await tx.client.update({ where: { id: g.id }, data: { ...complement, ...(notes ? { notes } : {}), emailOptOut: g.emailOptOut || a.emailOptOut, infolettreOptOut: g.infolettreOptOut || a.infolettreOptOut } });
      await tx.client.delete({ where: { id: a.id } });
      return d;
    }, { timeout: 30_000 });
    journal.info(`[doublons] client ${a.id} fusionné dans ${g.id} : ${r.n} lignes déplacées`);
    if (rdvRepris && rdvRepris.getTime() > Date.now()) {
      const { planifierRappelsClient } = await import("@/lib/jobs/rappels-rdv");
      await planifierRappelsClient(g.id, rdvRepris).catch((e: unknown) => journal.error(`[doublons] rappels du RDV non replanifiés pour le client ${g.id}`, e));
    }
    return { ok: true, deplaces: r.n, tables: r.tables };
  } catch (e) {
    return { ok: false, error: erreurLisible(e) };
  }
}

export async function fusionnerLeads(garderId: string, absorberId: string): Promise<Res> {
  if (!garderId || !absorberId || garderId === absorberId) return { ok: false, error: "Choisis deux fiches différentes." };
  const { db, orgId } = await prismaOrg();
  const [g, a] = await Promise.all([db.lead.findFirst({ where: { id: garderId } }), db.lead.findFirst({ where: { id: absorberId } })]);
  if (!g || !a) return { ok: false, error: "Lead introuvable." };
  try {
    const r = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.org_id', ${orgId}, true)`;
      const d = await deplacer(tx, "Lead", g.id, a.id);
      // L2A-03 : les rappels du RDV (Appointment déplacé ci-dessus) suivent la fiche gardée ; les autres envois planifiés
      // de la fiche absorbée (relances, textos différés, envois planifiés…) sont annulés (ceux de la gardée continuent).
      await tx.$executeRaw`UPDATE "ScheduledJob" SET payload = jsonb_set(payload::jsonb, '{leadId}', to_jsonb(${g.id}::text)) WHERE status = 'PENDING' AND type = ANY(${JOBS_REPRIS_A_LA_FUSION}) AND payload->>'leadId' = ${a.id}`;
      await tx.$executeRaw`UPDATE "ScheduledJob" SET status = 'CANCELLED' WHERE status = 'PENDING' AND payload->>'leadId' = ${a.id}`;
      const complement = combler(g as Record<string, unknown>, a as Record<string, unknown>, ["clientId", "phone", "chatGuid", "address", "city", "postalCode", "source", "assignedToId", "valeurEstimee", "categorieTravauxId"]);
      // RDV : date et type ensemble, de l'absorbée si la gardée n'en a pas.
      const rdv = !g.rdvAt && a.rdvAt ? { rdvAt: a.rdvAt, rdvType: a.rdvType } : {};
      const meta = metaApresFusion(g, a);
      // metaLeadId est unique : vidé sur l'absorbée AVANT d'être écrit sur la gardée.
      if (meta.viderAbsorbee) await tx.lead.update({ where: { id: a.id }, data: { metaLeadId: null } });
      const stage = etapeApresFusion(g.stage, a.stage);
      const description = a.description?.trim() && a.description.trim() !== g.description?.trim() ? [g.description?.trim(), `[Fusionné de « ${a.title} »] ${a.description.trim()}`].filter(Boolean).join("\n\n") : undefined;
      await tx.lead.update({
        where: { id: g.id },
        data: {
          ...complement,
          ...rdv,
          ...(meta.data as Prisma.LeadUncheckedUpdateInput),
          ...(stage !== g.stage ? { stage } : {}),
          ...(description ? { description } : {}),
          optOut: g.optOut || a.optOut,
        },
      });
      await tx.lead.delete({ where: { id: a.id } });
      return d;
    }, { timeout: 30_000 });
    journal.info(`[doublons] lead ${a.id} fusionné dans ${g.id} : ${r.n} lignes déplacées`);
    return { ok: true, deplaces: r.n, tables: r.tables };
  } catch (e) {
    return { ok: false, error: erreurLisible(e) };
  }
}

/** Relie un lead au client qui existe déjà (même téléphone ou courriel). */
export async function relierLeadAuClient(leadId: string, clientId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const { db } = await prismaOrg();
  const [l, c] = await Promise.all([db.lead.findFirst({ where: { id: leadId }, select: { id: true, clientId: true } }), db.client.findFirst({ where: { id: clientId }, select: { id: true } })]);
  if (!l || !c) return { ok: false, error: "Lead ou client introuvable." };
  if (l.clientId && l.clientId !== clientId) return { ok: false, error: "Ce lead est déjà relié à un autre client." };
  await db.lead.update({ where: { id: leadId }, data: { clientId } });
  return { ok: true };
}
