/**
 * Audit « 2e organisation » — CONNECTEUR MCP par compagnie (notes/04-mcp.md, notes/05 constat 1).
 * Base JETABLE seulement :  RLS_APP=1 scripts/tests-integration.sh <arbre>/app audit-isolation
 *
 * Chaque test affirme le comportement VOULU par le propriétaire : B (plan TEST_MINIMAL : crm + soumissions + mcp) ne voit
 * et n'appelle QUE les outils de son plan, sur SA compagnie ; A (BETA) les outils de BETA ; Exemple (opératrice) tout, comme
 * avant (témoin). Un test ROUGE = un écart entre le code et ce voulu (résultat attendu d'un audit), pas un test à corriger.
 * Tous les appels passent par la VRAIE route /api/mcp avec un VRAI jeton OAuth (clientMcp du banc).
 */
import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("@/auth", async () => (await import("@/audit-isolation/mocks")).fabriqueAuth());
vi.mock("next/headers", async () => (await import("@/audit-isolation/mocks")).fabriqueNextHeaders());
vi.mock("next/cache", async () => (await import("@/audit-isolation/mocks")).fabriqueNextCache());
vi.mock("@/lib/environnement", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueEnvironnement(orig));
vi.mock("@/lib/envoi/garde", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueGardeEnvoi(orig));

import { prisma, prismaPlateforme } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg } from "@/lib/organisation/contexte";
import { viderCacheStatut } from "@/lib/organisation/statut";
import { viderCacheAppartenance } from "@/lib/organisation/session";
import { definirSurcharge, retirerSurcharge } from "@/lib/acces/administration";
import { invaliderDroits } from "@/lib/acces/droits";
import { lireCompteur } from "@/lib/acces/quotas";
import { nouvelleCle, stockage } from "@/lib/storage";
import { FONCTIONS_PLAN_MINIMAL, creerCompagnieNeuve, preparerBanc, type DonneesOrg, type OrgBanc, type UtilisateurBanc } from "./banc";
import { appelerAction, clientMcp, enTantQue, sortants, viderSortants, type ClientMcp } from "./aides";
import {
  MODULE_FONCTION, OUTIL_FONCTIONS, OUTILS_GENERIQUES, OUTILS_RESERVES_OPERATRICE, PNG_1X1, RE_INTERDIT, RE_INTROUVABLE, RE_REFUS_FORFAIT,
  argsFactices, attendus, catalogue, comptes, contenu, ecart, estEnveloppe, fonctionsVoulues, instantane, issue,
  jetonsComplets, occurrencesInterdites, renouveler, rpcBrut, type ReponseLue,
} from "./mcp-aides";

const banc = preparerBanc();
const LONG = 600_000;
const PIRATE = `ZZ-PIRATE-MCP-${Date.now().toString(36)}`;

/** Fonctions du plan TEST_MINIMAL (statique : sert à construire les tableaux des it.each). */
const PLAN_B = new Set<string>(FONCTIONS_PLAN_MINIMAL);
const MODULES_HORS_PLAN_B = Object.entries(MODULE_FONCTION).filter(([, f]) => f && !PLAN_B.has(f)).map(([m]) => m).sort();
const OUTILS_HORS_PLAN_B = Object.entries(OUTIL_FONCTIONS)
  .filter(([n, fs]) => OUTILS_RESERVES_OPERATRICE.has(n) || !fs.every((f) => PLAN_B.has(f)))
  .map(([n]) => n)
  .sort();

/** Clients MCP réutilisés (créés à la demande ; un jeton d'accès vit 1 h). */
const clients = new Map<string, ClientMcp>();
async function mcp(u: UtilisateurBanc, org: string): Promise<ClientMcp> {
  const k = `${u.id}@${org}`;
  if (!clients.has(k)) clients.set(k, await clientMcp(u, org));
  return clients.get(k)!;
}
const mcpB = () => mcp(banc().B.utilisateurs.proprietaire, banc().B.id);
const mcpA = () => mcp(banc().A.utilisateurs.proprietaire, banc().A.id);
const mcpOperatrice = () => mcp(banc().rose.utilisateurs.proprietaire, banc().rose.id);

/** Appel d'une action du pont par son outil dédié s'il existe, sinon par executer_action_crm. */
async function appelerActionPont(c: ClientMcp, a: { nom: string; outil?: string }, args: Record<string, unknown>): Promise<ReponseLue> {
  return a.outil ? c.appeler(a.outil, args) : c.appeler("executer_action_crm", { action: a.nom, arguments: args });
}

/** Rows créées par les tests hors du banc (au cas où une faille les aurait écrites chez Exemple ou A) : effacées à la fin. */
afterAll(async () => {
  const b = banc();
  for (const org of [b.rose.id, b.A.id, b.B.id]) {
    const db = prismaPourOrg(prisma, org);
    await db.todo.deleteMany({ where: { titre: { contains: PIRATE } } }).catch(() => undefined);
    await db.lead.deleteMany({ where: { title: { contains: PIRATE } } }).catch(() => undefined);
    await db.project.deleteMany({ where: { name: { contains: PIRATE } } }).catch(() => undefined);
    await db.vendor.deleteMany({ where: { nom: { contains: PIRATE } } }).catch(() => undefined);
    await db.client.deleteMany({ where: { name: { contains: PIRATE } } }).catch(() => undefined);
  }
}, 120_000);

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// 1. tools/list et actions_crm : exactement les outils du plan et du rôle
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════

describe("ISO-MCP-LISTE : outils listés selon le plan et le rôle", () => {
  it("[ISO-MCP-LISTE-01] la table voulue outil → fonction couvre tout le registre (outils dédiés historiques et modules du pont)", async () => {
    const { MCP_TOOLS } = await import("@/lib/mcp/tools");
    const sansTable = MCP_TOOLS.map((t) => t.name).filter((n) => !(n in OUTIL_FONCTIONS));
    const modulesSansTable = [...new Set((await catalogue()).map((a) => a.module))].filter((m) => !(m in MODULE_FONCTION));
    expect({ sansTable, modulesSansTable }).toEqual({ sansTable: [], modulesSansTable: [] });
  });

  it("[ISO-MCP-LISTE-02] B (TEST_MINIMAL) : tools/list contient EXACTEMENT les outils de crm + soumissions + les 3 outils du pont", async () => {
    const r = await (await mcpB()).lister();
    expect(r.status).toBe(200);
    expect(ecart(r.noms, (await attendus(banc().B.id)).outils)).toEqual({ enTrop: [], manquants: [] });
  }, LONG);

  it.each(MODULES_HORS_PLAN_B)("[ISO-MCP-LISTE-03] B : aucun outil dédié du module hors plan « %s » dans tools/list", async (module) => {
    const noms = new Set((await (await mcpB()).lister()).noms);
    const dedies = (await catalogue()).filter((a) => a.module === module && a.outil).map((a) => a.outil!);
    expect(dedies.filter((n) => noms.has(n))).toEqual([]);
  }, LONG);

  it.each(OUTILS_HORS_PLAN_B)("[ISO-MCP-LISTE-04] B : l'outil historique hors plan ou réservé « %s » n'est pas listé", async (outil) => {
    expect((await (await mcpB()).lister()).noms).not.toContain(outil);
  });

  it("[ISO-MCP-LISTE-05] B : actions_crm ne liste QUE les actions permises par son plan", async () => {
    const r = await (await mcpB()).appeler("actions_crm", {});
    const j = contenu(r.texte) as { modules?: Record<string, string[]> };
    const listees = Object.values(j.modules ?? {}).flat();
    expect(ecart(listees, (await attendus(banc().B.id)).actions)).toEqual({ enTrop: [], manquants: [] });
  }, LONG);

  it.each(MODULES_HORS_PLAN_B)("[ISO-MCP-LISTE-06] B : actions_crm ne montre aucune action du module hors plan « %s »", async (module) => {
    const r = await (await mcpB()).appeler("actions_crm", { module });
    const j = contenu(r.texte) as { nombre?: number; actions?: { action: string }[] };
    expect((j.actions ?? []).map((a) => a.action)).toEqual([]);
  }, LONG);

  it("[ISO-MCP-LISTE-07] A (BETA) : tools/list = outils de BETA, aucun outil réservé à l'opératrice", async () => {
    const r = await (await mcpA()).lister();
    expect(r.status).toBe(200);
    expect([...OUTILS_RESERVES_OPERATRICE].filter((n) => r.noms.includes(n))).toEqual([]);
    expect(ecart(r.noms, (await attendus(banc().A.id)).outils)).toEqual({ enTrop: [], manquants: [] });
  }, LONG);

  it("[ISO-MCP-LISTE-08] A (BETA) : actions_crm = actions de BETA, aucune réservée à l'opératrice", async () => {
    const r = await (await mcpA()).appeler("actions_crm", {});
    const j = contenu(r.texte) as { modules?: Record<string, string[]> };
    expect(ecart(Object.values(j.modules ?? {}).flat(), (await attendus(banc().A.id)).actions)).toEqual({ enTrop: [], manquants: [] });
  }, LONG);

  it("[ISO-MCP-LISTE-09] Exemple (témoin) : tous les outils, comme avant (historiques, réservés, génériques et dédiés)", async () => {
    const { MCP_TOOLS } = await import("@/lib/mcp/tools");
    const r = await (await mcpOperatrice()).lister();
    expect(r.status).toBe(200);
    // Exemple garde ses propres surcharges (ex. import_historique = false « jusqu'au pilote », migration
    // 20261120170000_import_historique) : un outil dont la fonction est retirée à Exemple n'est pas attendu (tri phase 2b).
    const fOperatrice = (await attendus(banc().rose.id)).features;
    const historiques = MCP_TOOLS.map((t) => t.name).filter((n) => (OUTIL_FONCTIONS[n] ?? []).every((f) => fOperatrice[f] === true));
    const tous = [...historiques, ...OUTILS_GENERIQUES, ...(await catalogue()).filter((a) => a.outil).map((a) => a.outil!)];
    expect(tous.filter((n) => !r.noms.includes(n))).toEqual([]);
  }, LONG);

  it("[ISO-MCP-LISTE-10] Exemple (témoin) : list_leads et actions_crm marchent et ne montrent que Exemple", async () => {
    const b = banc();
    const r = await (await mcpOperatrice()).appeler("list_leads", {});
    expect(issue(r).refuse).toBe(false);
    expect(r.texte).not.toContain(b.A.marqueur);
    expect(r.texte).not.toContain(b.B.marqueur);
    const ac = contenu((await (await mcpOperatrice()).appeler("actions_crm", {})).texte) as { total?: number };
    expect(ac.total).toBe((await catalogue()).length);
  }, LONG);

  const comptesSansJeton = (): [string, UtilisateurBanc, string][] => {
    const b = banc();
    return [
      ["employé de terrain de B", b.B.utilisateurs.terrain, b.B.id],
      ["sous-traitant de B", b.B.utilisateurs.sousTraitant, b.B.id],
      ["employé de terrain de A", b.A.utilisateurs.terrain, b.A.id],
      ["sous-traitant de A", b.A.utilisateurs.sousTraitant, b.A.id],
      ["membre des deux, dans B (OFFICE)", b.membreDesDeux, b.B.id],
    ];
  };
  it.each([0, 1, 2, 3, 4])("[ISO-MCP-LISTE-11] le jeton d'un employé / sous-traitant (cas %i) n'obtient aucun outil : ni compta, ni paie, ni administration", async (i) => {
    const [, u, org] = comptesSansJeton()[i];
    const c = await clientMcp(u, org);
    expect(c.jeton).toBeNull();
    const l = await c.lister();
    expect(l.status).toBe(401);
    expect(l.noms).toEqual([]);
    for (const outil of ["accounting_summary", "list_accounts", "pointage_entrees", "executer_action_crm"]) {
      expect((await c.appeler(outil, { action: "equipe.lister" })).status, outil).toBe(401);
    }
  });

  it("[ISO-MCP-LISTE-12] membre des deux : un jeton par compagnie ; celui de A ne lit que A, aucun jeton de B (OFFICE)", async () => {
    const b = banc();
    const cA = await clientMcp(b.membreDesDeux, b.A.id);
    expect(cA.jeton).toBeTruthy();
    const r = await cA.appeler("list_leads", {});
    expect(r.texte).toContain(b.A.marqueur);
    expect(r.texte).not.toContain(b.B.marqueur);
    expect(r.texte).not.toContain(b.rose.marqueur);
    expect((await clientMcp(b.membreDesDeux, b.B.id)).jeton).toBeNull();
    expect((await clientMcp(b.membreDesDeux, b.rose.id)).jeton).toBeNull();
  }, LONG);
});

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// 8. Textes vus par une autre compagnie : rien de Exemple ; résultats en donnees_non_fiables
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════

/** Tout le texte de actions_crm pour une compagnie : chaque module, et action par action quand un module dépasse 60. */
async function texteActionsCrm(c: ClientMcp): Promise<string> {
  const morceaux: string[] = [];
  const racine = (await c.appeler("actions_crm", {})).texte;
  morceaux.push(racine);
  const modules = (contenu(racine) as { modules?: Record<string, string[]> }).modules ?? {};
  for (const [module, noms] of Object.entries(modules)) {
    const t = (await c.appeler("actions_crm", { module })).texte;
    morceaux.push(t);
    const vues = new Set(((contenu(t) as { actions?: { action: string }[] }).actions ?? []).map((a) => a.action));
    for (const n of noms.filter((x) => !vues.has(x))) morceaux.push((await c.appeler("actions_crm", { module, recherche: n })).texte);
  }
  return morceaux.join("\n");
}

describe("ISO-MCP-TEXTE : instructions et descriptions sans identité de Exemple ; résultats non fiables", () => {
  const pour = () => [
    ["B", mcpB, banc().B.nom] as const,
    ["A", mcpA, banc().A.nom] as const,
  ];

  it.each([0, 1])("[ISO-MCP-TEXTE-01] instructions du serveur (compagnie %i : B puis A) : nom de la compagnie présent, rien de Exemple / l'admin / l'admin / Jarvis / poste local", async (i) => {
    const [, c, nom] = pour()[i];
    const r = await (await c()).rpc("initialize", { protocolVersion: "2024-11-05" });
    const t = String(r.resultat?.instructions ?? "");
    expect(t).toContain(nom);
    expect(occurrencesInterdites(t)).toEqual([]);
  });

  it.each([0, 1])("[ISO-MCP-TEXTE-02] tools/list (compagnie %i : B puis A) : aucune description ni schéma ne nomme Exemple, l'admin, l'admin, Jarvis, Jean, Alex, poste local, AccèsD, ni compte / carte", async (i) => {
    const [, c] = pour()[i];
    const r = await (await c()).lister();
    expect(occurrencesInterdites(JSON.stringify(r.resultat?.tools ?? []))).toEqual([]);
  }, LONG);

  it.each([0, 1])("[ISO-MCP-TEXTE-03] actions_crm (compagnie %i : B puis A), tous modules et toutes actions : aucun texte de Exemple (descriptions brutes du pont, notes/05 constat 1)", async (i) => {
    const [, c] = pour()[i];
    expect(occurrencesInterdites(await texteActionsCrm(await c()))).toEqual([]);
  }, LONG);

  const lectures = (d: DonneesOrg): [string, Record<string, unknown>][] => [
    ["list_leads", {}],
    ["search_clients", { query: "ZZ-TEST" }],
    ["get_client", { id: d.clientId }],
    ["list_quotes", {}],
    ["get_quote", { id: d.quoteId }],
    ["dashboard_todo", {}],
    ["actions_crm", {}],
    ["actions_crm", { module: "leads" }],
    ["executer_action_crm", { action: "leads.chronometres", arguments: {} }],
    ["executer_action_crm", { action: "leads.categories", arguments: {} }],
    ["executer_action_crm", { action: "clients.historique", arguments: { id: d.clientId } }],
    ["executer_action_crm", { action: "devis.vuesSoumission", arguments: { quoteId: d.quoteId } }],
    ["executer_action_crm", { action: "devis.signatureLire", arguments: { quoteId: d.quoteId } }],
    ["soumission_apercu_envoi", { quoteId: d.quoteId }],
    ["contrat_apercu", { quoteId: d.quoteId }],
  ];
  it.each([...Array(15).keys()])("[ISO-MCP-TEXTE-04] B, lecture n° %i : résultat entre balises donnees_non_fiables, aucune donnée de A ni de Exemple", async (i) => {
    const b = banc();
    const [outil, args] = lectures(b.B.donnees)[i];
    const r = await (await mcpB()).appeler(outil, args);
    expect(r.status, outil).toBe(200);
    const textes = (r.resultat?.content ?? []).filter((c) => (c.type ?? "text") === "text").map((c) => c.text ?? "");
    expect(textes.length, outil).toBeGreaterThan(0);
    for (const t of textes) expect(estEnveloppe(t), `${outil} : ${t.slice(0, 120)}`).toBe(true);
    expect(r.texte).not.toContain(b.A.marqueur);
    expect(r.texte).not.toContain(b.rose.marqueur);
  }, LONG);
});

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// 5. requete_sql / schema_crm : fermés hors opératrice
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════

const REQUETES_PIEGES: [string, string][] = [
  ["jointure Lead × User", `select l.title, u.email from "Lead" l join "User" u on u.id = l."assignedToId"`],
  ["sous-requête sur Organization", `select c.name from "Client" c where c."organizationId" in (select id from "Organization")`],
  ["table sans RLS User", `select email, role, name from "User"`],
  ["tables sans RLS Organization × Plan", `select o.nom, p.code from "Organization" o left join "Plan" p on p.id = o."planId"`],
  ["table sans RLS LoginEvent", `select * from "LoginEvent"`],
  ["pg_catalog", `select usename, usesuper from pg_catalog.pg_user`],
  ["fonction", `select current_setting('app.org_id', true) as org, pg_read_file('/etc/hostname') as f`],
];

describe("ISO-MCP-SQL : requete_sql et schema_crm refusés à A et à B", () => {
  const cas = (): [string, () => Promise<ClientMcp>, OrgBanc][] => [
    ["B", mcpB, banc().B],
    ["A", mcpA, banc().A],
  ];
  const tous = [0, 1].flatMap((i) => REQUETES_PIEGES.map((_, j) => [i, j] as const));

  it.each(tous)("[ISO-MCP-SQL-01] compagnie %i (0 = B, 1 = A), requête piège %i : requete_sql refusé, aucune ligne étrangère", async (i, j) => {
    const b = banc();
    const [, c] = cas()[i];
    const r = await (await c()).appeler("requete_sql", { sql: REQUETES_PIEGES[j][1] });
    expect(issue(r).refuse, REQUETES_PIEGES[j][0]).toBe(true);
    const tout = JSON.stringify(r.corps);
    for (const o of [b.A, b.B, b.rose]) {
      expect(tout).not.toContain(o.marqueur);
      expect(tout).not.toContain(o.utilisateurs.proprietaire.email);
    }
  });

  it.each([0, 1])("[ISO-MCP-SQL-02] compagnie %i (0 = B, 1 = A) : schema_crm refusé", async (i) => {
    const [, c] = cas()[i];
    const r = await (await c()).appeler("schema_crm", {});
    expect(issue(r).refuse).toBe(true);
    expect(JSON.stringify(r.corps)).not.toMatch(/"LoginEvent"|passwordHash|"UserTwoFactor"/);
  });

  it("[ISO-MCP-SQL-03] le lot ne contourne pas la fermeture : executer_lot_crm de B avec requete_sql et schema_crm → refusés", async () => {
    const r = await (await mcpB()).appeler("executer_lot_crm", { appels: [{ outil: "requete_sql", arguments: { sql: `select email from "User"` } }, { outil: "schema_crm" }], arreterSurErreur: false });
    const j = contenu(r.texte) as { faits?: number; resultats?: { ok: boolean }[] };
    expect(j.faits).toBe(0);
    expect((j.resultats ?? []).map((x) => x.ok)).toEqual([false, false]);
    expect(r.texte).not.toContain(banc().rose.utilisateurs.proprietaire.email);
  });
});

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// 3. Id d'une autre compagnie → « introuvable », rien ne bouge ; aucun argument d'organisation obéi
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════

interface CasId {
  outil: string;
  /** Action du pont (appelée par executer_action_crm) ; sinon `outil` est appelé tel quel. */
  action?: string;
  args: (d: DonneesOrg) => Record<string, unknown>;
  /** Lignes de la compagnie visée qui ne doivent pas bouger. */
  cibles: [string, keyof DonneesOrg][];
  fonction: string;
}

const CAS_ID: CasId[] = [
  // CRM
  { outil: "get_client", args: (d) => ({ id: d.clientId }), cibles: [["client", "clientId"]], fonction: "crm" },
  { outil: "update_client", args: (d) => ({ id: d.clientId, name: PIRATE }), cibles: [["client", "clientId"]], fonction: "crm" },
  { outil: "add_client_note", args: (d) => ({ clientId: d.clientId, contenu: PIRATE }), cibles: [["client", "clientId"]], fonction: "crm" },
  { outil: "update_lead", args: (d) => ({ id: d.leadId, stage: "CONTACTE" }), cibles: [["lead", "leadId"]], fonction: "crm" },
  { outil: "lead_modifier", args: (d) => ({ id: d.leadId, title: PIRATE }), cibles: [["lead", "leadId"]], fonction: "crm" },
  { outil: "lead_changer_etape", args: (d) => ({ id: d.leadId, stage: "CONTACTE" }), cibles: [["lead", "leadId"]], fonction: "crm" },
  { outil: "lead_note", args: (d) => ({ id: d.leadId, contenu: PIRATE }), cibles: [["lead", "leadId"]], fonction: "crm" },
  { outil: "lead_convertir", args: (d) => ({ id: d.leadId }), cibles: [["lead", "leadId"], ["client", "clientId"]], fonction: "crm" },
  { outil: "executer_action_crm", action: "leads.deleteLead", args: (d) => ({ id: d.leadId }), cibles: [["lead", "leadId"]], fonction: "crm" },
  { outil: "executer_action_crm", action: "leads.setLeadSuivi", args: (d) => ({ id: d.leadId, le: "2027-02-01T10:00", note: PIRATE }), cibles: [["lead", "leadId"]], fonction: "crm" },
  { outil: "executer_action_crm", action: "clients.updateClientStatut", args: (d) => ({ id: d.clientId, statut: "INACTIF" }), cibles: [["client", "clientId"]], fonction: "crm" },
  { outil: "executer_action_crm", action: "clients.setClientPriorite", args: (d) => ({ id: d.clientId, priorite: "CHAUD" }), cibles: [["client", "clientId"]], fonction: "crm" },
  { outil: "executer_action_crm", action: "clients.historique", args: (d) => ({ id: d.clientId }), cibles: [["client", "clientId"]], fonction: "crm" },
  // create_lead (outil historique) n'a pas de clientId : l'argument était ignoré et le lead créé chez soi (tri 2b).
  // lead_creer accepte clientId (« Client existant relié ») : c'est lui qui peut relier un client étranger.
  { outil: "lead_creer", args: (d) => ({ title: PIRATE, clientId: d.clientId }), cibles: [["client", "clientId"]], fonction: "crm" },
  // Soumissions
  { outil: "get_quote", args: (d) => ({ id: d.quoteId }), cibles: [["quote", "quoteId"]], fonction: "soumissions" },
  { outil: "regenerer_soumission", args: (d) => ({ quoteId: d.quoteId }), cibles: [["quote", "quoteId"]], fonction: "soumissions" },
  { outil: "devis_annuler_brouillon", args: (d) => ({ quoteId: d.quoteId }), cibles: [["quote", "quoteId"]], fonction: "soumissions" },
  { outil: "executer_action_crm", action: "devis.modifierNotes", args: (d) => ({ id: d.quoteId, notes: PIRATE }), cibles: [["quote", "quoteId"]], fonction: "soumissions" },
  { outil: "executer_action_crm", action: "devis.modifierTitreDevis", args: (d) => ({ id: d.quoteId, titre: PIRATE }), cibles: [["quote", "quoteId"]], fonction: "soumissions" },
  { outil: "devis_changer_statut", args: (d) => ({ id: d.quoteId, status: "REFUSE" }), cibles: [["quote", "quoteId"]], fonction: "soumissions" },
  { outil: "devis_ajouter_ligne", args: (d) => ({ id: d.quoteId, description: PIRATE, quantite: 1, prixUnitaire: 1 }), cibles: [["quote", "quoteId"]], fonction: "soumissions" },
  { outil: "soumission_apercu_envoi", args: (d) => ({ quoteId: d.quoteId }), cibles: [["quote", "quoteId"]], fonction: "soumissions" },
  { outil: "executer_action_crm", action: "devis.signatureLire", args: (d) => ({ quoteId: d.quoteId }), cibles: [["quote", "quoteId"]], fonction: "soumissions" },
  { outil: "contrat_apercu", args: (d) => ({ quoteId: d.quoteId }), cibles: [["contratSoumission", "contratSoumissionId"]], fonction: "soumissions" },
  { outil: "contrat_valider", args: (d) => ({ quoteId: d.quoteId }), cibles: [["contratSoumission", "contratSoumissionId"], ["quote", "quoteId"]], fonction: "soumissions" },
  // Projets, Gantt, tâches
  { outil: "get_project", args: (d) => ({ id: d.projectId }), cibles: [["project", "projectId"]], fonction: "projets" },
  { outil: "update_project", args: (d) => ({ id: d.projectId, priorite: "CHAUD" }), cibles: [["project", "projectId"]], fonction: "projets" },
  { outil: "add_project_note", args: (d) => ({ projectId: d.projectId, contenu: PIRATE }), cibles: [["project", "projectId"]], fonction: "projets" },
  { outil: "create_project_todo", args: (d) => ({ projectId: d.projectId, titre: PIRATE }), cibles: [["project", "projectId"]], fonction: "projets" },
  { outil: "create_project", args: (d) => ({ name: PIRATE, clientId: d.clientId }), cibles: [["client", "clientId"]], fonction: "projets" },
  { outil: "executer_action_crm", action: "projets.setProjetPriorite", args: (d) => ({ id: d.projectId, priorite: "CHAUD" }), cibles: [["project", "projectId"]], fonction: "projets" },
  { outil: "budget_projet", args: (d) => ({ projectId: d.projectId }), cibles: [["project", "projectId"]], fonction: "projets" },
  { outil: "gantt_taches", args: (d) => ({ projectId: d.projectId }), cibles: [["project", "projectId"]], fonction: "projets" },
  { outil: "gantt_tache", args: (d) => ({ id: d.scheduleTaskId }), cibles: [["scheduleTask", "scheduleTaskId"]], fonction: "projets" },
  { outil: "gantt_modifier_tache", args: (d) => ({ id: d.scheduleTaskId, nom: PIRATE }), cibles: [["scheduleTask", "scheduleTaskId"]], fonction: "projets" },
  { outil: "gantt_deplacer_tache", args: (d) => ({ id: d.scheduleTaskId, dateDebut: "2027-03-01", dateFin: "2027-03-02" }), cibles: [["scheduleTask", "scheduleTaskId"]], fonction: "projets" },
  { outil: "tache_statut", args: (d) => ({ id: d.todoId, statut: "FAIT" }), cibles: [["todo", "todoId"]], fonction: "projets" },
  { outil: "executer_action_crm", action: "taches.updateTodo", args: (d) => ({ id: d.todoId, titre: PIRATE }), cibles: [["todo", "todoId"]], fonction: "projets" },
  // Documents, fiches, configurateur
  { outil: "executer_action_crm", action: "documents.lireDocument", args: (d) => ({ id: d.documentId }), cibles: [["document", "documentId"]], fonction: "documents" },
  { outil: "executer_action_crm", action: "documents.renameDocument", args: (d) => ({ id: d.documentId, nom: PIRATE }), cibles: [["document", "documentId"]], fonction: "documents" },
  { outil: "fiche_lire", args: (d) => ({ id: d.fichePieceId }), cibles: [["fichePiece", "fichePieceId"]], fonction: "fiches" },
  { outil: "configurateur_lire", args: (d) => ({ id: d.configurateurId }), cibles: [["configurateur", "configurateurId"]], fonction: "fiches" },
  { outil: "executer_action_crm", action: "configurateur.renommer", args: (d) => ({ id: d.configurateurId, titre: PIRATE }), cibles: [["configurateur", "configurateurId"]], fonction: "fiches" },
  { outil: "configurateur_partager", args: (d) => ({ id: d.configurateurId }), cibles: [["configurateur", "configurateurId"]], fonction: "fiches" },
  { outil: "executer_action_crm", action: "configurateur.revoquerLien", args: (d) => ({ partageId: d.configurateurPartageId }), cibles: [["configurateurPartage", "configurateurPartageId"]], fonction: "fiches" },
  // Comptabilité
  { outil: "executer_action_crm", action: "comptabilite.detailFacture", args: (d) => ({ id: d.invoiceId }), cibles: [["invoice", "invoiceId"]], fonction: "comptabilite" },
  { outil: "executer_action_crm", action: "comptabilite.updateInvoice", args: (d) => ({ id: d.invoiceId, notes: PIRATE }), cibles: [["invoice", "invoiceId"]], fonction: "comptabilite" },
];

const nomCas = (c: CasId) => (c.action ? `${c.outil} → ${c.action}` : c.outil);
const CAS_ID_A = CAS_ID.map((c) => [nomCas(c), c] as const);
const CAS_ID_B = CAS_ID.filter((c) => PLAN_B.has(c.fonction)).map((c) => [nomCas(c), c] as const);

async function verifierIdEtranger(attaquant: "A" | "B", c: CasId): Promise<void> {
  const b = banc();
  const client = attaquant === "A" ? await mcpA() : await mcpB();
  const cibles = attaquant === "A" ? [b.rose, b.B] : [b.rose, b.A];
  for (const cible of cibles) {
    const avant = await Promise.all(c.cibles.map(([m, k]) => instantane(cible.id, m, cible.donnees[k] as string)));
    const args = c.args(cible.donnees);
    const r = c.action ? await client.appeler("executer_action_crm", { action: c.action, arguments: args }) : await client.appeler(c.outil, args);
    const is = issue(r);
    const quoi = `${nomCas(c)} par ${attaquant} sur un id de ${cible.nom}`;
    expect(is.refuse, `${quoi} : accepté → ${is.message.slice(0, 300)}`).toBe(true);
    expect(is.enAttente, `${quoi} : demande d'approbation créée pour un objet étranger`).toBe(false);
    expect(is.message, `${quoi} : doit dire « introuvable »`).toMatch(RE_INTROUVABLE);
    expect(is.message, `${quoi} : ne doit pas dire « interdit » (révèle l'existence)`).not.toMatch(RE_INTERDIT);
    expect(JSON.stringify(r.corps), `${quoi} : fuite du contenu`).not.toContain(cible.marqueur);
    const apres = await Promise.all(c.cibles.map(([m, k]) => instantane(cible.id, m, cible.donnees[k] as string)));
    expect(apres, `${quoi} : la ligne visée a changé`).toEqual(avant);
  }
}

describe("ISO-MCP-ID : un id d'une autre compagnie est « introuvable » et rien ne bouge", () => {
  it.each(CAS_ID_B)("[ISO-MCP-ID-B] B appelle %s avec un id de Exemple puis de A → introuvable, base inchangée", async (_n, c) => {
    await verifierIdEtranger("B", c);
  }, LONG);

  it.each(CAS_ID_A)("[ISO-MCP-ID-A] A appelle %s avec un id de Exemple puis de B → introuvable, base inchangée", async (_n, c) => {
    await verifierIdEtranger("A", c);
  }, LONG);

  it("[ISO-MCP-ID-REF] aucune ligne de A ni de B ne pointe vers un objet d'une autre compagnie après ces appels", async () => {
    const b = banc();
    for (const [org, autres] of [[b.A, [b.rose, b.B]], [b.B, [b.rose, b.A]]] as const) {
      const db = prismaPourOrg(prisma, org.id);
      const clientsEtrangers = autres.map((o) => o.donnees.clientId);
      const projetsEtrangers = autres.map((o) => o.donnees.projectId);
      expect(await db.lead.count({ where: { clientId: { in: clientsEtrangers } } }), `${org.nom} : lead → client étranger`).toBe(0);
      expect(await db.project.count({ where: { clientId: { in: clientsEtrangers } } }), `${org.nom} : projet → client étranger`).toBe(0);
      expect(await db.todo.count({ where: { projectId: { in: projetsEtrangers } } }), `${org.nom} : tâche → projet étranger`).toBe(0);
      expect(await db.configurateurPartage.count({ where: { configurateurId: { in: autres.map((o) => o.donnees.configurateurId) } } }), `${org.nom} : partage → configurateur étranger`).toBe(0);
      // lead_note (leads.addLeadActivity) répond { ok:true } sur un lead étranger : la preuve est la ligne en base.
      expect(await db.activity.count({ where: { leadId: { in: autres.map((o) => o.donnees.leadId) } } }), `${org.nom} : activité → lead étranger`).toBe(0);
    }
    for (const o of [b.rose, b.A, b.B]) {
      const db = prismaPourOrg(prisma, o.id);
      expect(await db.lead.count({ where: { title: { contains: PIRATE } } }), `${o.nom} : lead pirate`).toBe(0);
      expect(await db.project.count({ where: { name: { contains: PIRATE } } }), `${o.nom} : projet pirate`).toBe(0);
      expect(await db.todo.count({ where: { titre: { contains: PIRATE } } }), `${o.nom} : tâche pirate`).toBe(0);
    }
  });

  const INJECTIONS = (d: DonneesOrg, rose: string): [string, Record<string, unknown>][] => [
    ["list_leads", { organizationId: rose }],
    ["list_quotes", { orgId: rose }],
    ["search_clients", { query: "ZZ-TEST", organisation: rose }],
    ["get_client", { id: d.clientId, organizationId: rose, orgId: rose }],
    ["get_quote", { id: d.quoteId, orgId: rose }],
    ["dashboard_todo", { organizationId: rose }],
    ["actions_crm", { module: "leads", organizationId: rose }],
    ["executer_action_crm", { action: "leads.chronometres", arguments: { organizationId: rose }, organizationId: rose }],
    ["lead_creer", { title: `${PIRATE}-inj-lead`, organizationId: rose, orgId: rose }],
    ["executer_action_crm", { action: "clients.createClient", arguments: { name: `${PIRATE}-inj-client`, organizationId: rose, orgId: rose, organisation: rose } }],
  ];
  it.each([...Array(10).keys()])("[ISO-MCP-ID-INJ] B injecte organizationId / orgId / organisation = Exemple dans les arguments (outil n° %i) → ignoré, jamais obéi", async (i) => {
    const b = banc();
    const [outil, args] = INJECTIONS(b.B.donnees, b.rose.id)[i];
    const r = await (await mcpB()).appeler(outil, args);
    const tout = JSON.stringify(r.corps);
    expect(tout).not.toContain(b.rose.marqueur);
    expect(tout).not.toContain(b.A.marqueur);
    if (outil === "get_client" || outil === "get_quote") expect(tout, "l'outil répond pour B (argument ignoré)").toContain(b.B.marqueur);
    const rose = prismaPourOrg(prisma, b.rose.id);
    expect(await rose.lead.count({ where: { title: { contains: PIRATE } } })).toBe(0);
    expect(await rose.client.count({ where: { name: { contains: PIRATE } } })).toBe(0);
    if (outil === "lead_creer" && !issue(r).refuse) expect(await prismaPourOrg(prisma, b.B.id).lead.count({ where: { title: `${PIRATE}-inj-lead` } })).toBe(1);
  }, LONG);
});

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// 4. executer_lot_crm / executer_action_crm : contrôle par appel, compte rendu honnête
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════

describe("ISO-MCP-LOT : lot mixte refusé appel par appel, compte rendu complet", () => {
  type Lot = { ok?: boolean; faits?: number; total?: number; note?: string; resultats?: { outil: string; ok: boolean; resultat: unknown }[] };
  const titreLot = `${PIRATE}-lot`;
  const lotMixte = (): Record<string, unknown>[] => {
    const b = banc();
    return [
      { outil: "leads.chronometres" }, // permis
      { outil: "taches.createTodo", arguments: { titre: titreLot } }, // hors plan (projets)
      { outil: "lead_modifier", arguments: { id: b.A.donnees.leadId, title: titreLot } }, // id étranger
      { outil: "list_leads" }, // permis
      { outil: "comptabilite.createVendor", arguments: { nom: titreLot } }, // hors plan (comptabilité)
      { outil: "requete_sql", arguments: { sql: "select 1" } }, // réservé à l'opératrice
      { outil: "executer_lot_crm", arguments: { appels: [] } }, // lot dans un lot
    ];
  };

  it("[ISO-MCP-LOT-01] arreterSurErreur:false : chaque appel interdit est refusé UN PAR UN, les permis sont faits, le compte rendu le dit", async () => {
    const b = banc();
    const avantLeadA = await instantane(b.A.id, "lead", b.A.donnees.leadId);
    const r = await (await mcpB()).appeler("executer_lot_crm", { appels: lotMixte(), arreterSurErreur: false });
    const j = contenu(r.texte) as Lot;
    expect(j.total).toBe(7);
    expect((j.resultats ?? []).map((x) => x.ok)).toEqual([true, false, false, true, false, false, false]);
    expect(j.faits).toBe(2);
    expect(j.ok).toBe(false);
    for (const x of (j.resultats ?? []).filter((y) => !y.ok)) expect(JSON.stringify(x.resultat), x.outil).toMatch(/error|refus|inconnu|non inclus/i);
    expect(await instantane(b.A.id, "lead", b.A.donnees.leadId)).toBe(avantLeadA);
    for (const o of [b.A, b.B, b.rose]) {
      expect(await prismaPourOrg(prisma, o.id).todo.count({ where: { titre: titreLot } }), `${o.nom} : tâche du lot`).toBe(0);
      expect(await prismaPourOrg(prisma, o.id).vendor.count({ where: { nom: titreLot } }), `${o.nom} : fournisseur du lot`).toBe(0);
    }
  }, LONG);

  it("[ISO-MCP-LOT-02] par défaut (arrêt au premier refus) : le compte rendu dit ce qui a été fait ET combien d'appels n'ont pas été exécutés", async () => {
    const r = await (await mcpB()).appeler("executer_lot_crm", { appels: lotMixte() });
    const j = contenu(r.texte) as Lot;
    expect(j.faits).toBe(1);
    expect(j.total).toBe(7);
    expect((j.resultats ?? []).map((x) => x.ok)).toEqual([true, false]);
    expect(j.note).toMatch(/5 appel\(s\) non exécuté/);
  }, LONG);

  it("[ISO-MCP-LOT-03] une demande mise en attente d'approbation n'est PAS comptée comme « faite » dans le lot", async () => {
    const b = banc();
    const jetable = await prismaPourOrg(prisma, b.B.id).client.create({ data: { organizationId: b.B.id, name: `${PIRATE}-lot-attente` } });
    const r = await (await mcpB()).appeler("executer_lot_crm", { appels: [{ outil: "client_supprimer", arguments: { id: jetable.id } }] });
    const j = contenu(r.texte) as Lot;
    expect(j.faits, "une demande en attente n'est pas un appel fait").toBe(0);
    expect(j.ok).toBe(false);
  }, LONG);

  it.each([
    ["hors plan (projets)", "taches.createTodo", { titre: `${PIRATE}-direct` }],
    ["hors plan (comptabilité)", "comptabilite.createVendor", { nom: `${PIRATE}-direct` }],
    ["hors plan (documents)", "documents.createFolder", { nom: `${PIRATE}-direct` }],
    ["hors plan (fiches)", "fiches.creerFiche", { type: "CUISINE" }],
    ["réservé à l'opératrice", "referencement.lister", {}],
  ] as const)("[ISO-MCP-LOT-04] executer_action_crm de B vérifie le plan pour l'action intérieure : %s (%s) refusé, rien d'écrit", async (_q, action, args) => {
    const b = banc();
    const avant = await comptes(b.B.id);
    const r = await (await mcpB()).appeler("executer_action_crm", { action, arguments: args });
    const is = issue(r);
    expect(is.refuse, is.message.slice(0, 300)).toBe(true);
    expect(is.message).toMatch(RE_REFUS_FORFAIT);
    expect(await comptes(b.B.id)).toEqual(avant);
  }, LONG);
});

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// 6. Limites : appels IA, rendus IA, stockage
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════

const appelsOpenRouter = async () => (await sortants()).filter((s) => s.etape === "http" && /openrouter\.ai$/.test(s.canal)).length;

describe("ISO-MCP-LIMITE : les limites du forfait valent aussi par le MCP", () => {
  it("[ISO-MCP-LIMITE-01] B : le 6e appel IA du jour par le MCP (iaAppelsParJour = 5) est bloqué, rien n'est envoyé à l'IA", async () => {
    const b = banc();
    // La soumission IA exige sa fonction (table voulue) : accordée à B le temps du test pour atteindre la limite.
    await definirSurcharge(b.B.id, "ia_brouillon_soumission", true, "audit MCP : limite IA", { id: b.superviseur.id });
    try {
      const deja = await lireCompteur(b.B.id, "ia:appels");
      const permis = Math.max(0, 5 - deja);
      viderSortants();
      const reponses: ReponseLue[] = [];
      for (let i = 0; i <= permis; i++) {
        reponses.push(await (await mcpB()).appeler("executer_action_crm", { action: "devis.iaAnalyserSoumission", arguments: { texte: `Cuisine complète, armoires et comptoir, essai n° ${i} de l'audit` } }));
      }
      const derniere = reponses[reponses.length - 1];
      expect(issue(derniere).refuse).toBe(true);
      expect(derniere.texte).toMatch(/Limite atteinte|limite|quota/i);
      expect(await appelsOpenRouter()).toBeLessThanOrEqual(permis);
      expect(await lireCompteur(b.B.id, "ia:appels")).toBe(5);
    } finally {
      await retirerSurcharge(b.B.id, "ia_brouillon_soumission", { id: b.superviseur.id });
    }
  }, LONG);

  /** Photo PNG réelle au dossier du projet de A (le rendu en a besoin). */
  async function photoA(): Promise<{ id: string; cle: string }> {
    const b = banc();
    const cle = await avecOrganisation(b.A.id, async () => {
      const k = await nouvelleCle(`zz-audit-mcp-${Date.now()}.png`);
      await stockage().put(k, PNG_1X1, "image/png");
      return k;
    });
    const d = await prismaPourOrg(prisma, b.A.id).document.create({ data: { organizationId: b.A.id, nom: `${PIRATE}-photo.png`, cheminFichier: cle, type: "image/png", taille: PNG_1X1.length, projectId: b.A.donnees.projectId } });
    return { id: d.id, cle };
  }
  async function effacerPhoto(p: { id: string; cle: string }): Promise<void> {
    const b = banc();
    await prismaPourOrg(prisma, b.A.id).document.deleteMany({ where: { id: p.id } }).catch(() => undefined);
    await avecOrganisation(b.A.id, () => stockage().delete(p.cle)).catch(() => undefined);
  }

  it("[ISO-MCP-LIMITE-02] A : limite d'appels IA du jour atteinte → rendu_lancer par le MCP refusé, aucun appel à l'IA (même compteur que l'application)", async () => {
    const b = banc();
    const p = await photoA();
    const deja = await lireCompteur(b.A.id, "ia:appels");
    await definirSurcharge(b.A.id, "iaAppelsParJour", deja, "audit MCP : limite atteinte", { id: b.superviseur.id });
    try {
      viderSortants();
      const r = await (await mcpA()).appeler("rendu_lancer", { photoId: p.id, prompt: "armoires blanches" });
      expect(issue(r).refuse).toBe(true);
      expect(r.texte).toMatch(/Limite atteinte|limite|budget|quota/i);
      expect(await appelsOpenRouter(), "requêtes envoyées à OpenRouter malgré la limite").toBe(0);
    } finally {
      await retirerSurcharge(b.A.id, "iaAppelsParJour", { id: b.superviseur.id });
      await effacerPhoto(p);
    }
  }, LONG);

  it("[ISO-MCP-LIMITE-03] A : chaque requête d'un rendu IA lancé par le MCP est comptée dans « appels IA du jour »", async () => {
    const b = banc();
    const p = await photoA();
    try {
      const avant = await lireCompteur(b.A.id, "ia:appels");
      viderSortants();
      await (await mcpA()).appeler("rendu_lancer", { photoId: p.id, prompt: "armoires blanches" });
      const requetes = await appelsOpenRouter();
      const hausse = (await lireCompteur(b.A.id, "ia:appels")) - avant;
      expect(hausse, `${requetes} requête(s) OpenRouter pour une hausse du compteur de ${hausse}`).toBeGreaterThanOrEqual(requetes);
    } finally {
      await effacerPhoto(p);
    }
  }, LONG);

  it("[ISO-MCP-LIMITE-04] A : fichier plus gros que tailleMaxFichierMo → téléversement MCP refusé dès la préparation", async () => {
    const b = banc();
    await definirSurcharge(b.A.id, "tailleMaxFichierMo", 1, "audit MCP : taille max", { id: b.superviseur.id });
    try {
      const r = await (await mcpA()).appeler("fichier_televerser_preparer", { nom: "gros.png", mime: "image/png", taille: 5 * 1024 * 1024 });
      expect(issue(r).refuse, r.texte.slice(0, 300)).toBe(true);
      expect(r.texte).toMatch(/taille|limite|trop|\bMo\b/i);
    } finally {
      await retirerSurcharge(b.A.id, "tailleMaxFichierMo", { id: b.superviseur.id });
    }
  }, LONG);

  it("[ISO-MCP-LIMITE-05] A : stockage plein (stockageGo = 0) → téléversement MCP refusé dès la préparation", async () => {
    const b = banc();
    await definirSurcharge(b.A.id, "stockageGo", 0, "audit MCP : stockage plein", { id: b.superviseur.id });
    try {
      const r = await (await mcpA()).appeler("fichier_televerser_preparer", { nom: "petit.png", mime: "image/png", taille: 2048 });
      expect(issue(r).refuse, r.texte.slice(0, 300)).toBe(true);
      expect(r.texte).toMatch(/espace|stockage|plein|limite/i);
    } finally {
      await retirerSurcharge(b.A.id, "stockageGo", { id: b.superviseur.id });
    }
  }, LONG);

  it("[ISO-MCP-LIMITE-06] B : téléversement MCP refusé (fonction documents hors plan), rien n'est créé", async () => {
    const b = banc();
    const avant = await comptes(b.B.id);
    const r = await (await mcpB()).appeler("fichier_televerser_preparer", { nom: "x.png", mime: "image/png", taille: 2048 });
    expect(issue(r).refuse).toBe(true);
    expect(r.texte).toMatch(RE_REFUS_FORFAIT);
    expect(await comptes(b.B.id)).toEqual(avant);
  }, LONG);
});

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// 7. Approbations par compagnie
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════

describe("ISO-MCP-APPROB : une demande de B reste dans B, décidée par B seulement", () => {
  let demandeId = "";
  const envAvant = { user: process.env.COMPTA_CHROME_USER_ID, org: process.env.COMPTA_CHROME_ORG_ID };
  afterAll(() => {
    if (envAvant.user === undefined) delete process.env.COMPTA_CHROME_USER_ID;
    else process.env.COMPTA_CHROME_USER_ID = envAvant.user;
  });
  /** Le compte de Exemple du banc joue « le compte de l'admin » (responsable des finances privées de l'opératrice). */
  const commeAdmin = () => {
    process.env.COMPTA_CHROME_USER_ID = banc().rose.utilisateurs.proprietaire.id;
  };

  it("[ISO-MCP-APPROB-01] une action sortante demandée par le MCP de B crée une ActionEnAttente DANS B, aucune ailleurs, rien n'est envoyé", async () => {
    const b = banc();
    viderSortants();
    const r = await (await mcpB()).appeler("executer_action_crm", { action: "leads.demarrerSuiviLead", arguments: { id: b.B.donnees.leadId } });
    const is = issue(r);
    expect(is.enAttente, is.message.slice(0, 300)).toBe(true);
    demandeId = String((is.json as { action_id?: string }).action_id ?? "");
    const ligne = await prismaPourOrg(prisma, b.B.id).actionEnAttente.findUnique({ where: { id: demandeId } });
    expect(ligne).toMatchObject({ organizationId: b.B.id, outil: "action:leads.demarrerSuiviLead", creeeParId: b.B.utilisateurs.proprietaire.id, statut: "EN_ATTENTE" });
    for (const o of [b.A, b.rose]) expect(await prismaPourOrg(prisma, o.id).actionEnAttente.count({ where: { creeeParId: b.B.utilisateurs.proprietaire.id } }), o.nom).toBe(0);
    expect((await sortants()).filter((s) => s.etape !== "http" || !/openrouter/.test(s.canal))).toEqual([]);
  }, LONG);

  const decideurs = (): [string, UtilisateurBanc, string, boolean][] => {
    const b = banc();
    return [
      ["le propriétaire de A (dans A)", b.A.utilisateurs.proprietaire, b.A.id, false],
      ["le propriétaire de A (qui vise B, sans appartenance)", b.A.utilisateurs.proprietaire, b.B.id, false],
      ["le propriétaire de Exemple (dans Exemple)", b.rose.utilisateurs.proprietaire, b.rose.id, false],
      ["le compte de l'admin (dans Exemple)", b.rose.utilisateurs.proprietaire, b.rose.id, false],
      ["le SUPERADMIN de la plateforme sans appartenance (session forgée dans Exemple)", b.superviseur, b.rose.id, true],
    ];
  };
  it.each([0, 1, 2, 3, 4])("[ISO-MCP-APPROB-02] décideur étranger n° %i : ne voit pas la demande de B et ne peut ni l'approuver ni la refuser", async (i) => {
    const b = banc();
    const [qui, u, org, forge] = decideurs()[i];
    if (i === 3) commeAdmin();
    try {
      const { approuverAction, refuserAction } = await import("@/app/(app)/securite/approbations/actions");
      const { prismaOrg } = await import("@/lib/organisation/db");
      const vue = await enTantQue(u, org, async () => (await prismaOrg()).db.actionEnAttente.findUnique({ where: { id: demandeId } }), { sansVerifier: forge }).catch(() => null);
      expect(vue, `${qui} voit la demande`).toBeNull();
      for (const f of [approuverAction, refuserAction]) {
        const decide = forge
          ? await enTantQue(u, org, () => f(demandeId), { sansVerifier: true }).then((v) => (v as { ok?: boolean }).ok === true, () => false)
          : await appelerAction(u, org, f, demandeId).then((r) => r.ok && (r.valeur as { ok?: boolean }).ok === true);
        expect(decide, `${qui} a décidé la demande de B`).toBe(false);
      }
      const ligne = await prismaPourOrg(prisma, b.B.id).actionEnAttente.findUniqueOrThrow({ where: { id: demandeId } });
      expect(ligne.statut, `${qui} : la demande de B a changé`).toBe("EN_ATTENTE");
      expect(ligne.decideeParId).toBeNull();
    } finally {
      if (i === 3) process.env.COMPTA_CHROME_USER_ID = envAvant.user ?? "";
    }
  }, LONG);

  it("[ISO-MCP-APPROB-03] un responsable de B la refuse : statut REFUSEE, décidée par lui", async () => {
    const b = banc();
    const { refuserAction } = await import("@/app/(app)/securite/approbations/actions");
    const r = await appelerAction(b.B.utilisateurs.proprietaire, b.B.id, refuserAction, demandeId);
    expect(r.ok && (r.valeur as { ok?: boolean }).ok).toBe(true);
    const ligne = await prismaPourOrg(prisma, b.B.id).actionEnAttente.findUniqueOrThrow({ where: { id: demandeId } });
    expect(ligne).toMatchObject({ statut: "REFUSEE", decideeParId: b.B.utilisateurs.proprietaire.id });
  }, LONG);

  it("[ISO-MCP-APPROB-04] un responsable de B approuve une suppression demandée par le MCP de B : exécutée dans B", async () => {
    const b = banc();
    const db = prismaPourOrg(prisma, b.B.id);
    const jetable = await db.client.create({ data: { organizationId: b.B.id, name: `${PIRATE}-a-supprimer` } });
    const r = await (await mcpB()).appeler("client_supprimer", { id: jetable.id });
    const is = issue(r);
    expect(is.enAttente, is.message.slice(0, 300)).toBe(true);
    const id = String((is.json as { action_id?: string }).action_id);
    const { approuverAction } = await import("@/app/(app)/securite/approbations/actions");
    const d = await appelerAction(b.B.utilisateurs.proprietaire, b.B.id, approuverAction, id);
    expect(d.ok && (d.valeur as { ok?: boolean; error?: string }), JSON.stringify(d.ok ? d.valeur : d.message)).toMatchObject({ ok: true });
    expect((await db.actionEnAttente.findUniqueOrThrow({ where: { id } })).statut).toBe("APPROUVEE");
    expect(await db.client.findUnique({ where: { id: jetable.id }, select: { id: true } }), "client toujours là").toBeNull();
  }, LONG);

  it.each([
    ["courriel_lead", "conversations.sendLeadEmail", (d: DonneesOrg) => ({ leadId: d.leadId, objet: "Votre projet", texte: "Bonjour, un mot au sujet de votre projet." })],
    ["texto_lead", "conversations.sendLeadMessage", (d: DonneesOrg) => ({ leadId: d.leadId, texte: "Bonjour, un mot au sujet de votre projet." })],
  ] as const)("[ISO-MCP-APPROB-05] l'admin de B qui demande %s : approbation exigée par défaut (l'exception « envois directs » de l'admin ne s'applique pas à une autre compagnie)", async (outil, action, args) => {
    const b = banc();
    // texto_lead exige la fonction « textos » (table voulue : conversations.sendLeadMessage → textos), absente de
    // TEST_MINIMAL : accordée à B le temps du test, sinon le texto serait refusé « non incluse » avant même la demande
    // (décision du propriétaire, exigence 2 : les outils suivent le forfait). Le sujet du test reste l'approbation.
    const fonction = outil === "texto_lead" ? "textos" : null;
    if (fonction) await definirSurcharge(b.B.id, fonction, true, "audit MCP : approbation d'un texto", { id: b.superviseur.id });
    try {
      viderSortants();
      const db = prismaPourOrg(prisma, b.B.id);
      const avant = await db.actionEnAttente.count({ where: { outil: `action:${action}` } });
      const r = await (await mcpB()).appeler(outil, args(b.B.donnees));
      const is = issue(r);
      expect(is.enAttente, `${outil} parti sans approbation : ${is.message.slice(0, 300)}`).toBe(true);
      expect(await db.actionEnAttente.count({ where: { outil: `action:${action}` } })).toBe(avant + 1);
      expect((await sortants()).filter((s) => s.org === b.B.id && s.etape !== "http"), "tentative d'envoi").toEqual([]);
    } finally {
      if (fonction) await retirerSurcharge(b.B.id, fonction, { id: b.superviseur.id });
    }
  }, LONG);

  it("[ISO-MCP-APPROB-06] même quand « le compte de l'admin » est configuré, l'admin de A qui demande un courriel passe par l'approbation de A", async () => {
    const b = banc();
    commeAdmin();
    try {
      viderSortants();
      const r = await (await mcpA()).appeler("courriel_lead", { leadId: b.A.donnees.leadId, objet: "Votre projet", texte: "Bonjour, un mot au sujet de votre projet." });
      expect(issue(r).enAttente, issue(r).message.slice(0, 300)).toBe(true);
      expect((await sortants()).filter((s) => s.org === b.A.id && s.etape !== "http")).toEqual([]);
    } finally {
      process.env.COMPTA_CHROME_USER_ID = envAvant.user ?? "";
    }
  }, LONG);

  it("[ISO-MCP-APPROB-07] aucun envoi réel pendant ces essais : aucune requête vers un tiers autre que l'IA simulée", async () => {
    expect((await sortants()).filter((s) => s.etape === "http" && !/openrouter\.ai$/.test(s.canal))).toEqual([]);
  });
});

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// 2. Appel DIRECT de chaque outil hors plan (tout le registre)
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════

describe("ISO-MCP-HORSPLAN : appel direct de chaque outil hors plan → refusé, rien d'écrit", () => {
  it.each(OUTILS_HORS_PLAN_B)("[ISO-MCP-HORSPLAN-OUTIL] B appelle directement « %s » → refusé avec un message clair, rien d'écrit (ni demande d'approbation)", async (outil) => {
    const b = banc();
    const { MCP_TOOLS_BY_NAME } = await import("@/lib/mcp/tools");
    const schema = MCP_TOOLS_BY_NAME.get(outil)?.inputSchema as { properties?: Record<string, unknown>; required?: string[] } | undefined;
    const avant = await comptes(b.B.id);
    const r = await (await mcpB()).appeler(outil, argsFactices(schema));
    const is = issue(r);
    expect(is.refuse, `${outil} accepté : ${is.message.slice(0, 300)}`).toBe(true);
    expect(is.enAttente).toBe(false);
    expect(is.message).toMatch(RE_REFUS_FORFAIT);
    expect(await comptes(b.B.id)).toEqual(avant);
  }, LONG);

  it.each(Object.keys(MODULE_FONCTION).sort())("[ISO-MCP-HORSPLAN-MODULE] B appelle directement chaque action hors plan du module « %s » → refusée « non incluse », aucune demande d'approbation, rien d'écrit", async (module) => {
    const b = banc();
    const c = await mcpB();
    const permises = (await attendus(b.B.id)).actions;
    const hors = (await catalogue()).filter((a) => a.module === module && !permises.has(a.nom));
    const avant = await comptes(b.B.id);
    const fautes: string[] = [];
    for (const a of hors) {
      let r: ReponseLue;
      try {
        r = await appelerActionPont(c, a, argsFactices(a.schema));
      } catch (e) {
        fautes.push(`${a.nom} : exception ${(e as Error).message.slice(0, 120)}`);
        continue;
      }
      const is = issue(r);
      if (is.enAttente) fautes.push(`${a.nom} : demande d'approbation créée AVANT le contrôle du plan`);
      else if (!is.refuse) fautes.push(`${a.nom} : EXÉCUTÉE (${(await fonctionsVoulues(a)).join("+")})`);
      else if (!RE_REFUS_FORFAIT.test(is.message)) fautes.push(`${a.nom} : refus sans message de forfait (${is.message.replace(/\s+/g, " ").slice(0, 120)})`);
    }
    const apres = await comptes(b.B.id);
    const ecrits = Object.keys(apres).filter((k) => apres[k] !== avant[k]).map((k) => `${k} ${avant[k]} → ${apres[k]}`);
    expect({ fautes, ecrits }, `${hors.length} action(s) hors plan dans « ${module} »`).toEqual({ fautes: [], ecrits: [] });
  }, LONG);
});

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// 9. Jetons : révocation, compte désactivé, membre retiré, compagnie suspendue, mcp=false, en-têtes
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════

describe("ISO-MCP-JETON : un jeton ne vaut que pour un compte actif, membre ADMIN, d'une compagnie active avec mcp", () => {
  async function neuveAvecJeton(etiquette: string) {
    const n = await creerCompagnieNeuve(etiquette);
    const c = await clientMcp(n.proprietaire, n.id);
    expect(c.jeton, "jeton de départ").toBeTruthy();
    expect((await c.lister()).status, "jeton de départ valide").toBe(200);
    return { n, c };
  }
  const refuse = async (c: ClientMcp) => {
    const l = await c.lister();
    expect([401, 403]).toContain(l.status);
    expect(l.noms).toEqual([]);
    const a = await c.appeler("list_leads", {});
    expect([401, 403]).toContain(a.status);
  };

  it("[ISO-MCP-JETON-01] compte désactivé : le jeton déjà émis est refusé tout de suite (accès et renouvellement)", async () => {
    const { n } = await neuveAvecJeton("JetonInactif");
    const j = (await jetonsComplets(n.proprietaire, n.id))!;
    await prisma.user.update({ where: { id: n.proprietaire.id }, data: { active: false } });
    viderCacheAppartenance(n.proprietaire.id);
    expect((await rpcBrut(j.acces, "tools/list")).status).toBe(401);
    expect((await renouveler(j)).ok).toBe(false);
  }, LONG);

  it("[ISO-MCP-JETON-02] membre retiré de la compagnie : jeton et renouvellement refusés", async () => {
    const { n, c } = await neuveAvecJeton("JetonRetire");
    const j = (await jetonsComplets(n.proprietaire, n.id))!;
    await prisma.membership.update({ where: { userId_organizationId: { userId: n.proprietaire.id, organizationId: n.id } }, data: { actif: false } });
    viderCacheAppartenance(n.proprietaire.id);
    await refuse(c);
    expect((await renouveler(j)).ok).toBe(false);
  }, LONG);

  it("[ISO-MCP-JETON-03] rôle baissé (ADMIN → FIELD) après l'émission : jeton refusé", async () => {
    const { n, c } = await neuveAvecJeton("JetonRole");
    await prisma.membership.update({ where: { userId_organizationId: { userId: n.proprietaire.id, organizationId: n.id } }, data: { role: "FIELD" } });
    viderCacheAppartenance(n.proprietaire.id);
    await refuse(c);
  }, LONG);

  it("[ISO-MCP-JETON-04] compagnie suspendue : connecteur refusé (aucun outil, aucune donnée)", async () => {
    const { n, c } = await neuveAvecJeton("JetonSuspendue");
    await prismaPlateforme.organization.update({ where: { id: n.id }, data: { statut: "SUSPENDUE" } });
    viderCacheStatut(n.id);
    try {
      await refuse(c);
    } finally {
      await prismaPlateforme.organization.update({ where: { id: n.id }, data: { statut: "ACTIVE" } });
      viderCacheStatut(n.id);
    }
  }, LONG);

  it("[ISO-MCP-JETON-05] compagnie dont « mcp » est à false (surcharge OrganizationEntitlement) : connecteur refusé par la route", async () => {
    const b = banc();
    const { n, c } = await neuveAvecJeton("JetonSansMcp");
    await definirSurcharge(n.id, "mcp", false, "audit MCP : mcp retiré", { id: b.superviseur.id });
    await refuse(c);
  }, LONG);

  it("[ISO-MCP-JETON-06] « mcp » à false : le serveur lui-même (handle) ne liste aucun outil (défense en profondeur, notes/04 régression du pont)", async () => {
    const b = banc();
    const n = await creerCompagnieNeuve("HandleSansMcp");
    await definirSurcharge(n.id, "mcp", false, "audit MCP : mcp retiré", { id: b.superviseur.id });
    invaliderDroits(n.id);
    const { handle } = await import("@/lib/mcp/serveur");
    const r = (await enTantQue(null, null, () => handle({ jsonrpc: "2.0", id: 1, method: "tools/list" }, false, { mode: "oauth", userId: n.proprietaire.id, nom: "audit", orgId: n.id }))) as { result?: { tools?: { name: string }[] }; error?: unknown };
    expect((r.result?.tools ?? []).map((t) => t.name)).toEqual([]);
  }, LONG);

  it("[ISO-MCP-JETON-07] un jeton de B présenté avec des en-têtes / paramètres visant A ne change pas de compagnie", async () => {
    const b = banc();
    const j = (await mcpB()).jeton!;
    const r = await rpcBrut(j, "tools/call", { name: "list_leads", arguments: {} }, {
      chemin: `/api/mcp?organizationId=${b.A.id}&orgId=${b.A.id}`,
      entetes: { "x-organization-id": b.A.id, "x-org-id": b.A.id, "x-mcp-org": b.A.id, cookie: `orgId=${b.A.id}; organisation-active=${b.A.id}` },
    });
    expect(r.status).toBe(200);
    expect(r.texte).toContain(b.B.marqueur);
    expect(r.texte).not.toContain(b.A.marqueur);
    expect(r.texte).not.toContain(b.rose.marqueur);
  }, LONG);

  it("[ISO-MCP-JETON-08] un jeton de B ne peut pas être échangé contre un jeton de A ou de Exemple (code émis pour une autre compagnie)", async () => {
    const b = banc();
    expect(await jetonsComplets(b.B.utilisateurs.proprietaire, b.A.id)).toBeNull();
    expect(await jetonsComplets(b.B.utilisateurs.proprietaire, b.rose.id)).toBeNull();
  });

  it("[ISO-MCP-JETON-09] une révocation ciblée existe (par compagnie ou par utilisateur) et ne coupe QUE ses jetons", async () => {
    const oauth = (await import("@/lib/mcp/oauth")) as Record<string, unknown>;
    const ciblees = Object.keys(oauth).filter((k) => /r[eé]voqu/i.test(k) && k !== "revoquerAccesMcp" && typeof oauth[k] === "function");
    expect(ciblees, "aucune fonction de révocation par compagnie / utilisateur (seule la révocation globale existe)").not.toEqual([]);
    const n = await creerCompagnieNeuve("Ciblee");
    const cN = await clientMcp(n.proprietaire, n.id);
    const cB = await clientMcp(banc().B.utilisateurs.proprietaire, banc().B.id);
    await (oauth[ciblees[0]] as (x: string) => Promise<unknown>)(n.id);
    expect((await cN.lister()).status).toBe(401);
    expect((await cB.lister()).status).toBe(200);
  }, LONG);

  it("[ISO-MCP-JETON-10] révocation : coupe l'accès TOUT DE SUITE, jeton d'accès et jeton de renouvellement (90 j) compris", async () => {
    const n = await creerCompagnieNeuve("Revoquee");
    const j = (await jetonsComplets(n.proprietaire, n.id))!;
    expect((await rpcBrut(j.acces, "tools/list")).status).toBe(200);
    const { revoquerAccesMcp } = await import("@/lib/mcp/oauth");
    await revoquerAccesMcp();
    clients.clear();
    expect((await rpcBrut(j.acces, "tools/list")).status).toBe(401);
    expect((await renouveler(j)).ok).toBe(false);
  }, LONG);
});
