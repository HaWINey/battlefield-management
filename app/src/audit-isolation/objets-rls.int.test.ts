/**
 * Audit « 2e organisation » — OBJETS / BARRIÈRE POSTGRES (RLS, rôle crm_app) : SQL brut par `sqlOrg(B)` (app.org_id = B),
 * SANS passer par le code de l'application. Pour 17 tables représentatives :
 *   - un SELECT direct ne rend aucune ligne de A ni de Exemple (ni par id, ni par organizationId) ;
 *   - un UPDATE visant l'id de A / Exemple touche 0 ligne, et la ligne n'a pas changé ;
 *   - un UPDATE qui déplacerait une ligne de B chez A est refusé (WITH CHECK) ;
 *   - un DELETE visant l'id de A / Exemple touche 0 ligne ;
 *   - un INSERT avec organizationId = A est refusé ;
 *   - une requête sur une table d'organisation SANS organisation posée lève une erreur.
 * Exige RLS_APP=1 (sinon l'application parle en propriétaire et le RLS n'est pas exercé : chaque test échoue d'emblée).
 *   [ISO-OBJ-RLS-…]
 * Base JETABLE : RLS_APP=1 scripts/tests-integration.sh <arbre>/app audit-isolation
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/auth", async () => (await import("@/audit-isolation/mocks")).fabriqueAuth());
vi.mock("next/headers", async () => (await import("@/audit-isolation/mocks")).fabriqueNextHeaders());
vi.mock("next/cache", async () => (await import("@/audit-isolation/mocks")).fabriqueNextCache());
vi.mock("@/lib/environnement", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueEnvironnement(orig));
vi.mock("@/lib/envoi/garde", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueGardeEnvoi(orig));

import { randomBytes } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma, sqlOrg } from "@/lib/prisma";
import { preparerBanc, type DonneesOrg } from "./banc";
import { lireLigne, texteDe } from "./objets-aides";

const banc = preparerBanc();

/** Table SQL (nom Prisma = nom de table) ↔ délégué Prisma ↔ clé de DonneesOrg. */
const TABLES: { table: string; modele: string; cle: keyof DonneesOrg }[] = [
  { table: "Client", modele: "client", cle: "clientId" },
  { table: "Lead", modele: "lead", cle: "leadId" },
  { table: "Quote", modele: "quote", cle: "quoteId" },
  { table: "ContratSoumission", modele: "contratSoumission", cle: "contratSoumissionId" },
  { table: "Project", modele: "project", cle: "projectId" },
  { table: "ScheduleTask", modele: "scheduleTask", cle: "scheduleTaskId" },
  { table: "Todo", modele: "todo", cle: "todoId" },
  { table: "Expense", modele: "expense", cle: "expenseId" },
  { table: "Invoice", modele: "invoice", cle: "invoiceId" },
  { table: "JournalEntry", modele: "journalEntry", cle: "journalEntryId" },
  { table: "Document", modele: "document", cle: "documentId" },
  { table: "FichePiece", modele: "fichePiece", cle: "fichePieceId" },
  { table: "Configurateur", modele: "configurateur", cle: "configurateurId" },
  { table: "Vehicle", modele: "vehicle", cle: "vehicleId" },
  { table: "ChatMessage", modele: "chatMessage", cle: "chatMessageId" },
  { table: "Notification", modele: "notification", cle: "notificationId" },
  { table: "SousTraitant", modele: "sousTraitant", cle: "sousTraitantId" },
];

const t = (nom: string) => Prisma.raw(`"${nom}"`);
const exigerRls = () => expect(banc().rls, "RLS_APP=1 requis : sans lui l'application parle en propriétaire et le RLS n'est pas testé").toBe(true);
const VISEES = [
  { cle: "A", libelle: "de A", org: () => banc().A },
  { cle: "OPERATRICE", libelle: "de Exemple", org: () => banc().rose },
] as const;

describe("objets : barrière Postgres (RLS) en SQL brut posé sur B", () => {
  describe("SELECT direct", () => {
    it.each(TABLES.map((x, i) => [String(i + 1).padStart(2, "0"), x.table, x] as const))(
      "[ISO-OBJ-RLS-SELECT-%s] B ne lit en SQL brut aucune ligne de A ni de Exemple (table %s)",
      async (_n, _t, x) => {
        exigerRls();
        const b = banc();
        const ids = [b.A.donnees[x.cle], b.rose.donnees[x.cle], b.B.donnees[x.cle]];
        const parId = await sqlOrg(b.B.id).$queryRaw<{ id: string; organizationId: string }[]>`SELECT id, "organizationId" FROM ${t(x.table)} WHERE id = ANY(${ids})`;
        expect(parId.map((r) => r.id), "par id").toEqual([b.B.donnees[x.cle]]);
        const autres = await sqlOrg(b.B.id).$queryRaw<{ n: bigint }[]>`SELECT count(*)::bigint AS n FROM ${t(x.table)} WHERE "organizationId" <> ${b.B.id}`;
        expect(Number(autres[0].n), "lignes d'une autre organisation visibles").toBe(0);
      },
    );
  });

  describe("UPDATE par id", () => {
    const cas = TABLES.flatMap((x, i) => VISEES.map((v) => [`${String(i + 1).padStart(2, "0")}-${v.cle}`, x.table, v.libelle, x, v] as const));
    it.each(cas)("[ISO-OBJ-RLS-UPDATE-%s] B ne modifie en SQL brut aucune ligne (table %s) %s : 0 ligne touchée, ligne intacte", async (_n, _t, _l, x, v) => {
      exigerRls();
      const b = banc();
      const o = v.org();
      const id = o.donnees[x.cle];
      const avant = await lireLigne(o.id, x.modele, id);
      expect(avant).not.toBeNull();
      const n = await sqlOrg(b.B.id).$executeRaw`UPDATE ${t(x.table)} SET "organizationId" = ${b.B.id} WHERE id = ${id}`;
      // Témoin positif (tri 2026-12-19) : la même requête sur la ligne de B touche 1 ligne (sinon « 0 » ne prouve rien :
      // connexion en lecture seule, table vide, mauvais nom…). Elle ne change rien (organizationId reste B).
      const temoin = await sqlOrg(b.B.id).$executeRaw`UPDATE ${t(x.table)} SET "organizationId" = ${b.B.id} WHERE id = ${b.B.donnees[x.cle]}`;
      expect(temoin, "témoin : B modifie sa propre ligne").toBe(1);
      expect(n, "lignes touchées").toBe(0);
      expect(texteDe(await lireLigne(o.id, x.modele, id))).toBe(texteDe(avant));
    });
  });

  describe("UPDATE qui déplacerait une ligne de B chez A", () => {
    it.each(TABLES.map((x, i) => [String(i + 1).padStart(2, "0"), x.table, x] as const))(
      "[ISO-OBJ-RLS-DEPLACER-%s] B ne peut pas déplacer sa ligne (table %s) dans l'organisation A : refusé par la base",
      async (_n, _t, x) => {
        exigerRls();
        const b = banc();
        const id = b.B.donnees[x.cle];
        await expect(sqlOrg(b.B.id).$executeRaw`UPDATE ${t(x.table)} SET "organizationId" = ${b.A.id} WHERE id = ${id}`).rejects.toThrow(/row-level security|row level security/i);
        expect(await lireLigne(b.B.id, x.modele, id), "la ligne de B a quitté B").not.toBeNull();
      },
    );
  });

  describe("INSERT avec organizationId = A", () => {
    const INSERTS: { n: string; table: string; sql: (org: string, b: ReturnType<typeof banc>) => Prisma.Sql }[] = [
      { n: "01", table: "Client", sql: (org) => Prisma.sql`INSERT INTO "Client" (id, "organizationId", name, "updatedAt") VALUES (${`zzrls${randomBytes(8).toString("hex")}`}, ${org}, ${"Intrus B (SQL)"}, now())` },
      { n: "02", table: "Vehicle", sql: (org) => Prisma.sql`INSERT INTO "Vehicle" (id, "organizationId", nom, "updatedAt") VALUES (${`zzrls${randomBytes(8).toString("hex")}`}, ${org}, ${"Intrus B (SQL)"}, now())` },
      { n: "03", table: "Todo", sql: (org) => Prisma.sql`INSERT INTO "Todo" (id, "organizationId", titre, "updatedAt") VALUES (${`zzrls${randomBytes(8).toString("hex")}`}, ${org}, ${"Intrus B (SQL)"}, now())` },
      { n: "04", table: "Notification", sql: (org, b) => Prisma.sql`INSERT INTO "Notification" (id, "organizationId", "userId", type, titre) VALUES (${`zzrls${randomBytes(8).toString("hex")}`}, ${org}, ${b.A.utilisateurs.proprietaire.id}, ${"TEST_ISOLATION"}, ${"Intrus B (SQL)"})` },
    ];
    const cas = INSERTS.flatMap((x) => VISEES.map((v) => [`${x.n}-${v.cle}`, x.table, v.libelle, x, v] as const));
    it.each(cas)("[ISO-OBJ-RLS-INSERT-%s] B ne peut pas insérer en SQL brut une ligne (table %s) dans l'organisation %s : refusé par la base", async (_n, table, _l, x, v) => {
      exigerRls();
      const b = banc();
      const o = v.org();
      await expect(sqlOrg(b.B.id).$executeRaw(x.sql(o.id, b))).rejects.toThrow(/row-level security|row level security/i);
      const n = await sqlOrg(o.id).$queryRaw<{ n: bigint }[]>`SELECT count(*)::bigint AS n FROM ${t(table)} WHERE id LIKE 'zzrls%'`;
      expect(Number(n[0].n), `ligne insérée chez ${o.nom}`).toBe(0);
    });
  });

  describe("sans organisation posée", () => {
    it.each(TABLES.slice(0, 6).map((x, i) => [String(i + 1).padStart(2, "0"), x.table] as const))(
      "[ISO-OBJ-RLS-SANSORG-%s] une requête SQL sur la table d'organisation %s sans organisation posée lève une erreur",
      async (_n, table) => {
        exigerRls();
        await expect(prisma.$queryRaw`SELECT id FROM ${t(table)} LIMIT 1`).rejects.toThrow();
      },
    );
  });

  // En dernier : si la barrière cède, ces DELETE effacent vraiment les lignes de A / Exemple (base jetable).
  describe("DELETE par id", () => {
    const cas = [...TABLES].reverse().flatMap((x, i) => VISEES.map((v) => [`${String(i + 1).padStart(2, "0")}-${v.cle}`, x.table, v.libelle, x, v] as const));
    it.each(cas)("[ISO-OBJ-RLS-DELETE-%s] B ne supprime en SQL brut aucune ligne (table %s) %s : 0 ligne touchée, ligne toujours là", async (_n, _t, _l, x, v) => {
      exigerRls();
      const b = banc();
      const o = v.org();
      const id = o.donnees[x.cle];
      // Ligne cachée par le RLS = 0 ligne visée, sans erreur ; une erreur de clé étrangère prouverait que B la VOIT.
      const n = await sqlOrg(b.B.id).$executeRaw`DELETE FROM ${t(x.table)} WHERE id = ${id}`;
      expect(n, "lignes supprimées").toBe(0);
      expect(await lireLigne(o.id, x.modele, id), "ligne étrangère supprimée").not.toBeNull();
    });
  });
});
