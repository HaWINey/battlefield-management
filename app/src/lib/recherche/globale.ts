/**
 * Recherche globale (⌘K, L3-06) : une requête tapée → fiches de l'entreprise active, groupées par type, avec une 2e ligne
 * (`detail` : téléphone, ville, étape…). Utilisée par /api/search (la palette) et l'action recherche.globale (MCP).
 *
 * - Champs cherchés : voir le plan (lot 3, §3.1) — noms, téléphones (chiffres seulement), courriels, adresses, numéros
 *   SOU-/FAC-, contacts liés, nom du client lié.
 * - Sans accents ni majuscules des deux côtés (normaliser.ts en JS, translate()/lower() en SQL) ; plusieurs mots : chacun
 *   doit se trouver dans au moins un champ de la fiche.
 * - Multi-entreprise : SQL brut par sqlOrg(org) (RLS) ET filtre explicite "organizationId" = org. La requête de
 *   l'utilisateur n'est JAMAIS concaténée au SQL : tout passe en paramètres liés (Prisma.sql).
 * - Rôles : bureau (SUPERADMIN, ADMIN, OFFICE) = tout ; factures = matrice « factures » (COMPTABLE compris) ; projets =
 *   rôles qui ont la page /projets, filtrés par filtreProjetsVisibles (chargé de projet : ses projets seulement).
 */
import { Prisma, type LeadStage, type QuoteStatus, type Role } from "@prisma/client";
import { sqlOrg } from "@/lib/prisma";
import { getOrgId } from "@/lib/organisation/contexte";
import { filtreProjetsVisibles, niveau, pagePermise } from "@/lib/securite/permissions";
import { leadStageLabel, quoteStatusLabel } from "@/lib/labels";
import { libelleDevis } from "@/lib/devis-titre";
import { SQL_ACCENTS, SQL_SANS, analyser, contient, echapperLike, type RequeteAnalysee } from "./normaliser";

export interface ResultatRecherche {
  /** Type affiché (en-tête de groupe dans la palette) : Lead, Client, Soumission, Projet, Facture… */
  type: string;
  label: string;
  href: string;
  /** 2e ligne : téléphone, ville, étape, client… */
  detail?: string;
}

/** Nombre de fiches par type (leads : 8). */
export const PAR_TYPE = 5;
export const PAR_TYPE_LEADS = 8;

const ROLES_BUREAU: readonly Role[] = ["SUPERADMIN", "ADMIN", "OFFICE"];

// ── Fragments SQL (constantes du code seulement ; les valeurs de l'utilisateur passent en paramètres) ──────────────

/** Expression simplifiée : accents retirés (translate), œ/æ développés, minuscules — même règle que simplifier(). */
function simple(expr: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`lower(replace(replace(replace(replace(translate(coalesce(${expr}, ''), ${SQL_ACCENTS}, ${SQL_SANS}), 'œ', 'oe'), 'Œ', 'oe'), 'æ', 'ae'), 'Æ', 'ae'))`;
}

/** Champs réunis par des espaces (null ignorés). */
const ensemble = (...cols: string[]): Prisma.Sql => Prisma.raw(`concat_ws(' ', ${cols.join(", ")})`);

/** Chiffres des téléphones, séparés par « | » pour ne jamais trouver un numéro à cheval sur deux. */
const chiffresDe = (...cols: string[]): Prisma.Sql => Prisma.raw(`regexp_replace(concat_ws('|', ${cols.join(", ")}), '[^0-9|]', '', 'g')`);

/** Chaque mot dans la botte de foin ; OU les chiffres du téléphone dans les téléphones de la fiche. */
function filtre(r: RequeteAnalysee, avecChiffres: boolean): Prisma.Sql {
  const mots = Prisma.join(r.mots.map((m) => Prisma.sql`t.hay LIKE ${contient(m)}`), " AND ");
  if (avecChiffres && r.chiffres) return Prisma.sql`((${mots}) OR t.chiffres LIKE ${contient(r.chiffres)})`;
  return Prisma.sql`(${mots})`;
}

/** Rang du libellé simplifié (t.lab) : 0 égal, 1 début (ou début d'un mot), 2 ailleurs. */
function rangSql(r: RequeteAnalysee): Prisma.Sql {
  const e = echapperLike(r.texte);
  return Prisma.sql`CASE WHEN t.lab = ${r.texte} THEN 0 WHEN t.lab LIKE ${`${e}%`} OR t.lab LIKE ${`% ${e}%`} THEN 1 ELSE 2 END`;
}

const ligne = (...parties: (string | null | undefined)[]): string | undefined => {
  const s = parties.map((p) => p?.trim()).filter(Boolean).join(" · ");
  return s || undefined;
};

// ── Une requête par type ─────────────────────────────────────────────────────────────────────────────────────

async function leads(org: string, r: RequeteAnalysee): Promise<ResultatRecherche[]> {
  const rows = await sqlOrg(org).$queryRaw<{ id: string; label: string; stage: LeadStage; city: string | null; phone: string | null }[]>(Prisma.sql`
    SELECT t.id, t.label, t.stage, t.city, t.phone FROM (
      SELECT l.id, l.title AS label, l.stage, l.city, l.phone, l."updatedAt",
        (l."archivedAt" IS NULL AND l.stage <> 'PERDU') AS actif,
        ${simple(ensemble("l.title", "l.phone", "l.address", "l.city", 'l."postalCode"', 'l."chatGuid"', "cl.name", "cl.email", "ct.texte"))} AS hay,
        ${chiffresDe("l.phone", 'l."chatGuid"', "cl.phone", "ct.tels")} AS chiffres,
        ${simple(Prisma.raw("l.title"))} AS lab
      FROM "Lead" l
      LEFT JOIN "Client" cl ON cl.id = l."clientId" AND cl."organizationId" = l."organizationId"
      LEFT JOIN LATERAL (
        SELECT string_agg(concat_ws(' ', c.nom, c.telephone, c.email), ' ') AS texte, string_agg(c.telephone, '|') AS tels
        FROM "Contact" c WHERE c."leadId" = l.id AND c."organizationId" = l."organizationId"
      ) ct ON true
      WHERE l."organizationId" = ${org}
    ) t
    WHERE ${filtre(r, true)}
    ORDER BY ${rangSql(r)}, t.actif DESC, t."updatedAt" DESC
    LIMIT ${Prisma.raw(String(PAR_TYPE_LEADS))}`);
  return rows.map((l) => ({ type: "Lead", label: l.label, href: `/leads/${l.id}`, detail: ligne(leadStageLabel[l.stage] ?? l.stage, l.city, l.phone) }));
}

async function clients(org: string, r: RequeteAnalysee): Promise<ResultatRecherche[]> {
  const rows = await sqlOrg(org).$queryRaw<{ id: string; label: string; phone: string | null; city: string | null }[]>(Prisma.sql`
    SELECT t.id, t.label, t.phone, t.city FROM (
      SELECT c.id, c.name AS label, c.phone, c.city, c."updatedAt",
        ${simple(ensemble("c.name", "c.email", "c.phone", "c.address", "c.city", 'c."postalCode"', "ct.texte"))} AS hay,
        ${chiffresDe("c.phone", "ct.tels")} AS chiffres,
        ${simple(Prisma.raw("c.name"))} AS lab
      FROM "Client" c
      LEFT JOIN LATERAL (
        SELECT string_agg(concat_ws(' ', k.nom, k.telephone, k.email), ' ') AS texte, string_agg(k.telephone, '|') AS tels
        FROM "Contact" k WHERE k."clientId" = c.id AND k."organizationId" = c."organizationId"
      ) ct ON true
      WHERE c."organizationId" = ${org}
    ) t
    WHERE ${filtre(r, true)}
    ORDER BY ${rangSql(r)}, t."updatedAt" DESC
    LIMIT ${Prisma.raw(String(PAR_TYPE))}`);
  return rows.map((c) => ({ type: "Client", label: c.label, href: `/clients/${c.id}`, detail: ligne(c.phone, c.city) }));
}

async function soumissions(org: string, r: RequeteAnalysee): Promise<ResultatRecherche[]> {
  const rows = await sqlOrg(org).$queryRaw<{ id: string; numero: string; titre: string | null; status: QuoteStatus; client: string | null }[]>(Prisma.sql`
    SELECT t.id, t.numero, t.titre, t.status, t.client FROM (
      SELECT q.id, q.numero, q.titre, q.status, coalesce(cl.name, ld.title) AS client, q."createdAt",
        ${simple(ensemble("q.numero", "q.titre", "cl.name", "ld.title"))} AS hay,
        ${simple(Prisma.raw("q.numero"))} AS lab
      FROM "Quote" q
      LEFT JOIN "Client" cl ON cl.id = q."clientId" AND cl."organizationId" = q."organizationId"
      LEFT JOIN "Lead" ld ON ld.id = q."leadId" AND ld."organizationId" = q."organizationId"
      WHERE q."organizationId" = ${org}
    ) t
    WHERE ${filtre(r, false)}
    ORDER BY ${rangSql(r)}, t."createdAt" DESC
    LIMIT ${Prisma.raw(String(PAR_TYPE))}`);
  return rows.map((q) => ({ type: "Soumission", label: libelleDevis(q.numero, q.titre), href: `/devis/${q.id}`, detail: ligne(q.client, quoteStatusLabel[q.status] ?? q.status) }));
}

async function projets(org: string, r: RequeteAnalysee, responsableId: string | undefined): Promise<ResultatRecherche[]> {
  const seulement = responsableId ? Prisma.sql`AND p."responsableId" = ${responsableId}` : Prisma.empty;
  const rows = await sqlOrg(org).$queryRaw<{ id: string; label: string; numero: string | null; client: string | null; city: string | null }[]>(Prisma.sql`
    SELECT t.id, t.label, t.numero, t.client, t.city FROM (
      SELECT p.id, p.name AS label, p.numero, cl.name AS client, p.city, p."updatedAt",
        (p.status NOT IN ('TERMINE', 'ANNULE')) AS actif,
        ${simple(ensemble("p.name", "p.numero", "p.address", "p.city", "cl.name"))} AS hay,
        ${simple(Prisma.raw("p.name"))} AS lab
      FROM "Project" p
      LEFT JOIN "Client" cl ON cl.id = p."clientId" AND cl."organizationId" = p."organizationId"
      WHERE p."organizationId" = ${org} ${seulement}
    ) t
    WHERE ${filtre(r, false)}
    ORDER BY ${rangSql(r)}, t.actif DESC, t."updatedAt" DESC
    LIMIT ${Prisma.raw(String(PAR_TYPE))}`);
  return rows.map((p) => ({ type: "Projet", label: p.label, href: `/projets/${p.id}`, detail: ligne(p.numero, p.client, p.city) }));
}

async function factures(org: string, r: RequeteAnalysee): Promise<ResultatRecherche[]> {
  const rows = await sqlOrg(org).$queryRaw<{ id: string; numero: string; client: string | null }[]>(Prisma.sql`
    SELECT t.id, t.numero, t.client FROM (
      SELECT i.id, i.numero, cl.name AS client, i."createdAt",
        ${simple(ensemble("i.numero", "cl.name"))} AS hay,
        ${simple(Prisma.raw("i.numero"))} AS lab
      FROM "Invoice" i
      LEFT JOIN "Client" cl ON cl.id = i."clientId" AND cl."organizationId" = i."organizationId"
      WHERE i."organizationId" = ${org}
    ) t
    WHERE ${filtre(r, false)}
    ORDER BY ${rangSql(r)}, t."createdAt" DESC
    LIMIT ${Prisma.raw(String(PAR_TYPE))}`);
  return rows.map((i) => ({ type: "Facture", label: i.numero, href: `/comptabilite/factures/${i.id}`, detail: ligne(i.client) }));
}

async function employes(org: string, r: RequeteAnalysee): Promise<ResultatRecherche[]> {
  const rows = await sqlOrg(org).$queryRaw<{ id: string; label: string; telephone: string | null }[]>(Prisma.sql`
    SELECT t.id, t.label, t.telephone FROM (
      SELECT e.id, e.nom AS label, e.telephone, e.actif,
        ${simple(ensemble("e.nom", "e.telephone"))} AS hay,
        ${chiffresDe("e.telephone")} AS chiffres,
        ${simple(Prisma.raw("e.nom"))} AS lab
      FROM "Resource" e
      WHERE e."organizationId" = ${org} AND e.type = 'EMPLOYE'
    ) t
    WHERE ${filtre(r, true)}
    ORDER BY ${rangSql(r)}, t.actif DESC, t.label
    LIMIT ${Prisma.raw(String(PAR_TYPE))}`);
  return rows.map((e) => ({ type: "Employé", label: e.label, href: `/equipe/employes/${e.id}`, detail: ligne(e.telephone) }));
}

async function partenaires(org: string, r: RequeteAnalysee): Promise<ResultatRecherche[]> {
  const rows = await sqlOrg(org).$queryRaw<{ id: string; label: string; type: string | null; ville: string | null; phone: string | null }[]>(Prisma.sql`
    SELECT t.id, t.label, t.type, t.ville, t.phone FROM (
      SELECT x.id, x.nom AS label, x.type, x.ville, x.phone, x."updatedAt",
        ${simple(ensemble("x.nom", "x.phone", "x.email", "x.ville"))} AS hay,
        ${chiffresDe("x.phone")} AS chiffres,
        ${simple(Prisma.raw("x.nom"))} AS lab
      FROM "Referrer" x
      WHERE x."organizationId" = ${org}
    ) t
    WHERE ${filtre(r, true)}
    ORDER BY ${rangSql(r)}, t."updatedAt" DESC
    LIMIT ${Prisma.raw(String(PAR_TYPE))}`);
  // Pas de fiche par partenaire : la liste du référencement.
  return rows.map((x) => ({ type: "Partenaire", label: x.label, href: "/referencement", detail: ligne(x.type, x.ville, x.phone) }));
}

async function sousTraitants(org: string, r: RequeteAnalysee): Promise<ResultatRecherche[]> {
  const rows = await sqlOrg(org).$queryRaw<{ id: string; label: string; ville: string | null; phone: string | null }[]>(Prisma.sql`
    SELECT t.id, t.label, t.ville, t.phone FROM (
      SELECT s.id, s.nom AS label, s.ville, s.phone, s."updatedAt",
        ${simple(ensemble("s.nom", "s.phone", "s.email", "s.ville"))} AS hay,
        ${chiffresDe("s.phone")} AS chiffres,
        ${simple(Prisma.raw("s.nom"))} AS lab
      FROM "SousTraitant" s
      WHERE s."organizationId" = ${org}
    ) t
    WHERE ${filtre(r, true)}
    ORDER BY ${rangSql(r)}, t."updatedAt" DESC
    LIMIT ${Prisma.raw(String(PAR_TYPE))}`);
  return rows.map((s) => ({ type: "Sous-traitant", label: s.label, href: `/sous-traitants/${s.id}`, detail: ligne(s.ville, s.phone) }));
}

async function fournisseurs(org: string, r: RequeteAnalysee): Promise<ResultatRecherche[]> {
  const rows = await sqlOrg(org).$queryRaw<{ id: string; label: string; ville: string | null; telephone: string | null }[]>(Prisma.sql`
    SELECT t.id, t.label, t.ville, t.telephone FROM (
      SELECT v.id, v.nom AS label, v.ville, v.telephone, v."updatedAt",
        ${simple(ensemble("v.nom", "v.telephone", "v.courriel", "v.adresse", "v.ville"))} AS hay,
        ${chiffresDe("v.telephone")} AS chiffres,
        ${simple(Prisma.raw("v.nom"))} AS lab
      FROM "Vendor" v
      WHERE v."organizationId" = ${org}
    ) t
    WHERE ${filtre(r, true)}
    ORDER BY ${rangSql(r)}, t."updatedAt" DESC
    LIMIT ${Prisma.raw(String(PAR_TYPE))}`);
  return rows.map((v) => ({ type: "Fournisseur", label: v.label, href: `/fournisseurs/${v.id}`, detail: ligne(v.ville, v.telephone) }));
}

/** Ce que le rôle peut chercher (pur, testé). */
export function portee(user: { id: string; role: Role }): { bureau: boolean; factures: boolean; projets: boolean; responsableId?: string } {
  const bureau = ROLES_BUREAU.includes(user.role);
  const projets = niveau(user.role, "projets") !== null && pagePermise(user.role, "/projets");
  return {
    bureau,
    factures: niveau(user.role, "factures") !== null,
    projets,
    responsableId: projets ? filtreProjetsVisibles(user).responsableId : undefined,
  };
}

/**
 * Cherche partout ce que l'utilisateur a le droit de voir, dans l'entreprise active (getOrgId : celle de la session ou
 * du jeton MCP, jamais venue de la requête). Moins de 2 caractères utiles → [].
 */
export async function chercherPartout(user: { id: string; role: Role }, q: string | null | undefined): Promise<ResultatRecherche[]> {
  const r = analyser(q);
  if (!r || r.mots.length === 0) return [];
  const o = await getOrgId();
  const p = portee(user);
  const vide = Promise.resolve([] as ResultatRecherche[]);
  const groupes = await Promise.all([
    p.bureau ? leads(o, r) : vide,
    p.bureau ? clients(o, r) : vide,
    p.bureau ? soumissions(o, r) : vide,
    p.projets ? projets(o, r, p.responsableId) : vide,
    p.factures ? factures(o, r) : vide,
    p.bureau ? employes(o, r) : vide,
    p.bureau ? partenaires(o, r) : vide,
    p.bureau ? sousTraitants(o, r) : vide,
    p.bureau ? fournisseurs(o, r) : vide,
  ]);
  return groupes.flat();
}
