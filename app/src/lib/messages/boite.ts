/**
 * L4-06 — Boîte « À répondre » (/messages) : lecture (UNE requête SQL plafonnée, jamais une par lead) et « Traité ».
 * Règles : lib/messages/boite-logique.ts (même définition que les WHERE ci-dessous).
 *
 * Multi-entreprise : SQL brut par sqlOrg(org) (RLS) ET filtre explicite "organizationId" = org ; organisation = celle de
 * la session ou du jeton MCP (getOrgId), jamais un argument. Écriture de MessageTraite par prismaPourOrg.
 */
import { Prisma } from "@prisma/client";
import { prisma, sqlOrg } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { CANAL_TRAITE_LEAD, estCanalAutre, estDesabonne, estTraite, type CanalBoite, type FiltresBoite, type VueBoite } from "./boite-logique";

export interface FilBoite {
  leadId: string;
  nom: string;
  engagementStatus: string;
  etape: string;
  assigne: string | null;
  categorie: { id: string; libelle: string; couleur: string; icone: string | null } | null;
  /** Dernier message du fil (tout sens). */
  dernier: { canal: string; sens: string; ia: boolean; le: Date; extrait: string };
  /** Dernier message REÇU du client (null = le client n'a jamais écrit). */
  recuLe: Date | null;
  traiteLe: Date | null;
  desabonne: boolean;
  /** Dans la boîte « À répondre » (même règle que la vue). */
  aRepondre: boolean;
}

export interface ResultatBoite {
  fils: FilBoite[];
  /** Nombre total de fils de la vue (avant le plafond). */
  total: number;
  /** Il en reste au-delà du plafond (« voir plus »). */
  plus: boolean;
}

interface Ligne {
  leadId: string;
  nom: string;
  engagementStatus: string;
  etape: string;
  optOut: boolean;
  assigne: string | null;
  categorieId: string | null;
  categorieLibelle: string | null;
  categorieCouleur: string | null;
  categorieIcone: string | null;
  canal: string;
  sens: string;
  ia: boolean;
  dernierLe: Date;
  extrait: string;
  recuLe: Date | null;
  traiteLe: Date | null;
  total: number;
}

// ── Fragments SQL (constantes du code seulement ; les valeurs passent en paramètres liés) ──────────────────────────

/** Dernier message du fil (d) et dernier message reçu (r) : index LeadMessage(leadId, createdAt), une sonde par lead. */
const JOINTURES = Prisma.sql`
  JOIN LATERAL (
    SELECT m.channel, m.direction, left(m.body, 280) AS body, m."aiGenerated", m."createdAt"
    FROM "LeadMessage" m
    WHERE m."leadId" = l.id AND m."organizationId" = l."organizationId"
    ORDER BY m."createdAt" DESC, m.id DESC
    LIMIT 1
  ) d ON true
  LEFT JOIN "MessageTraite" t ON t."organizationId" = l."organizationId" AND t.canal = ${CANAL_TRAITE_LEAD} AND t."refId" = l.id`;

const NON_DESABONNE = Prisma.sql`l."optOut" = false AND l."engagementStatus" <> 'OPT_OUT'`;

/** Condition de chaque vue (lib/messages/boite-logique.ts). */
function conditionVue(vue: VueBoite): Prisma.Sql {
  switch (vue) {
    case "a-repondre":
      return Prisma.sql`AND d.direction = 'INBOUND' AND (t."traiteLe" IS NULL OR t."traiteLe" < d."createdAt") AND ${NON_DESABONNE}`;
    case "ia":
      // L'IA (Alex) a écrit en dernier et le lead n'est pas passé à l'humain.
      return Prisma.sql`AND d.direction = 'OUTBOUND' AND d."aiGenerated" = true AND l."engagementStatus" <> 'HANDOFF' AND ${NON_DESABONNE}`;
    case "fermes":
      return Prisma.sql`AND t."traiteLe" IS NOT NULL AND t."traiteLe" >= d."createdAt"`;
    default:
      return Prisma.empty;
  }
}

function conditionCanal(canal: CanalBoite): Prisma.Sql {
  if (canal === "courriel") return Prisma.sql`AND d.channel = 'EMAIL'`;
  if (canal === "texto") return Prisma.sql`AND d.channel <> 'EMAIL'`;
  return Prisma.empty;
}

/** Fils de la boîte selon les filtres : HANDOFF en tête, puis dernier message reçu (récent d'abord). */
export async function lireBoite(f: FiltresBoite, orgId?: string): Promise<ResultatBoite> {
  // L7-09 : Messenger, Instagram, partenaires, sous-traitants ne sont pas des fils de leads (lib/messages/autres-canaux.ts).
  if (estCanalAutre(f.canal)) return { fils: [], total: 0, plus: false };
  const org = orgId ?? (await getOrgId());
  const lignes = await sqlOrg(org).$queryRaw<Ligne[]>(Prisma.sql`
    SELECT l.id AS "leadId", l.title AS nom, l."engagementStatus", l.stage::text AS etape, l."optOut",
           u.name AS assigne,
           c.id AS "categorieId", c.libelle AS "categorieLibelle", c.couleur AS "categorieCouleur", c.icone AS "categorieIcone",
           d.channel AS canal, d.direction AS sens, d."aiGenerated" AS ia, d."createdAt" AS "dernierLe", d.body AS extrait,
           (SELECT max(r."createdAt") FROM "LeadMessage" r
             WHERE r."leadId" = l.id AND r."organizationId" = l."organizationId" AND r.direction = 'INBOUND') AS "recuLe",
           t."traiteLe",
           (count(*) OVER ())::int AS total
    FROM "Lead" l
    ${JOINTURES}
    LEFT JOIN "User" u ON u.id = l."assignedToId"
    LEFT JOIN "CategorieTravaux" c ON c.id = l."categorieTravauxId" AND c."organizationId" = l."organizationId"
    WHERE l."organizationId" = ${org} AND l."archivedAt" IS NULL
      ${conditionVue(f.vue)} ${conditionCanal(f.canal)}
    ORDER BY (l."engagementStatus" = 'HANDOFF') DESC, "recuLe" DESC NULLS LAST, d."createdAt" DESC, l.id
    LIMIT ${f.limite}`);
  const total = lignes[0]?.total ?? 0;
  return {
    total,
    plus: total > lignes.length,
    fils: lignes.map((l) => {
      const desabonne = estDesabonne(l);
      const dernierLe = new Date(l.dernierLe);
      const traiteLe = l.traiteLe ? new Date(l.traiteLe) : null;
      return {
        leadId: l.leadId,
        nom: l.nom,
        engagementStatus: l.engagementStatus,
        etape: l.etape,
        assigne: l.assigne,
        categorie: l.categorieId ? { id: l.categorieId, libelle: l.categorieLibelle ?? "", couleur: l.categorieCouleur ?? "", icone: l.categorieIcone } : null,
        dernier: { canal: l.canal, sens: l.sens, ia: l.ia, le: dernierLe, extrait: l.extrait },
        recuLe: l.recuLe ? new Date(l.recuLe) : null,
        traiteLe,
        desabonne,
        aRepondre: !desabonne && l.sens === "INBOUND" && !estTraite({ dernierLe, traiteLe }),
      };
    }),
  };
}

/** Nombre de fils à répondre (pastille du menu, compte du filtre). Même condition que la vue « a-repondre ». */
export async function compterARepondre(orgId?: string): Promise<number> {
  const org = orgId ?? (await getOrgId());
  const [r] = await sqlOrg(org).$queryRaw<{ n: number }[]>(Prisma.sql`
    SELECT count(*)::int AS n
    FROM "Lead" l
    ${JOINTURES}
    WHERE l."organizationId" = ${org} AND l."archivedAt" IS NULL ${conditionVue("a-repondre")}`);
  return r?.n ?? 0;
}

/**
 * Marque le fil d'un lead « traité » maintenant : il sort de la boîte jusqu'au prochain message entrant. Le lead doit
 * être de l'organisation (sinon « introuvable »).
 */
export async function marquerFilTraite(leadId: string, userId: string | null, orgId?: string): Promise<{ ok: boolean; error?: string; traiteLe?: Date }> {
  const org = orgId ?? (await getOrgId());
  const db = prismaPourOrg(prisma, org);
  const lead = await db.lead.findFirst({ where: { id: leadId, organizationId: org }, select: { id: true } });
  if (!lead) return { ok: false, error: "Lead introuvable." };
  const traiteLe = new Date();
  await db.messageTraite.upsert({
    where: { organizationId_canal_refId: { organizationId: org, canal: CANAL_TRAITE_LEAD, refId: leadId } },
    create: { organizationId: org, canal: CANAL_TRAITE_LEAD, refId: leadId, traiteLe, userId },
    update: { traiteLe, userId },
  });
  return { ok: true, traiteLe };
}
