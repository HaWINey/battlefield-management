/**
 * API publique au-dessus du VRAI serveur MCP (lib/mcp/serveur.ts) :
 *  - mêmes outils qu'une connexion OAuth du même administrateur (liste identique, pont compris, règles de l'opératrice) ;
 *  - un outil ou une action soumis à approbation crée une demande et n'exécute rien, y compris les « envois directs
 *    de l'admin » (jamais par une clé) ;
 *  - le terminal du serveur n'est jamais joignable.
 * Base, textos, catalogue du pont et clé simulés.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActionMcp } from "@/lib/mcp/pont/types";

const h = vi.hoisted(() => ({
  org: "org_principale",
  cle: `bm_${"c".repeat(43)}`,
  catalogue: [] as ActionMcp[],
  db: {
    actionEnAttente: { create: vi.fn(async () => ({ id: "act_1" })) },
    auditLog: { create: vi.fn(async () => ({})) },
    membership: { findFirst: vi.fn() },
    organization: { findUnique: vi.fn(async () => ({ nom: "Entreprise B" })) },
  },
}));

vi.mock("@/lib/organisation/parametres", async () => ({ ORG_OPERATEUR_ID: "org_principale", getIdentite: async () => (await import("@/lib/organisation/identites.test.data")).IDENTITE_OPERATRICE }));
vi.mock("@/lib/prisma", () => ({ prisma: h.db, prismaPlateforme: h.db }));
vi.mock("@/lib/journal", () => ({ journal: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: vi.fn(), texterAdminSeulement: vi.fn(async () => undefined), lienCrm: (c: string) => c, estContactInterne: () => false, alerterBug: vi.fn(), suivreSante: vi.fn() }));
vi.mock("@/lib/organisation/statut", async (orig) => ({ ...(await orig<object>()), organisationDisponible: vi.fn(async () => true) }));
vi.mock("@/lib/acces/droits", () => ({ droitsDe: vi.fn(async () => ({ features: new Proxy({}, { get: () => true }) })) }));
vi.mock("@/lib/acces/garde", () => ({ refusFonction: vi.fn(async () => null), etatFonction: vi.fn(async () => "permis"), fonctionRefuseePourAction: vi.fn(async () => null) }));
vi.mock("@/lib/postiz/espace", () => ({ espacePostizConfigure: vi.fn(async () => false) }));
// Le créateur de la clé est « l'admin » pour les finances : l'exception des envois directs lui serait permise en OAuth.
vi.mock("@/lib/finances-privees/verrou", () => ({ peutVoirBanqueDe: () => true, estOrgFinancesPrivees: () => false, MESSAGE_FINANCES_PRIVEES: "privé" }));
vi.mock("@/lib/mcp/pont/catalogue", () => ({
  get CATALOGUE() {
    return h.catalogue;
  },
  get CATALOGUE_PAR_NOM() {
    return new Map(h.catalogue.map((a) => [a.nom, a]));
  },
}));
vi.mock("@/lib/securite/limite-base", async (orig) => ({
  ...(await orig<object>()),
  compteFenetre: vi.fn(async () => 0),
  limiteParFenetre: vi.fn(async () => ({ ok: true, compte: 1 })),
}));
vi.mock("./auth", () => ({
  authentifierCle: vi.fn(async (cle: string) =>
    cle === h.cle ? { cle: { id: "cle_1", nom: "Essai", prefixe: "bm_cccccccc" }, orgId: h.org, user: { id: "u_admin", name: "Admin", email: "a@x.test", role: "ADMIN" } } : null),
}));

import { NEEDS_APPROVAL } from "@/lib/ai/tool-policy";
import { MCP_TOOLS_BY_NAME } from "@/lib/mcp/tools";
import { ENVOIS_DIRECTS_ADMIN } from "@/lib/mcp/pont/envois-directs";
import { handle } from "@/lib/mcp/serveur";
import { traiterApi } from "./rest";

const T0 = Date.UTC(2026, 11, 19, 12, 0, 0);
const ENVOI_DIRECT = [...ENVOIS_DIRECTS_ADMIN][0]!;
const action = (p: Partial<ActionMcp>): ActionMcp => ({
  nom: "test.lire", module: "test", description: "Essai", categorie: "lecture",
  schema: { type: "object", properties: {} }, appeler: vi.fn().mockResolvedValue({ ok: true }), ...p,
});

const appel = (nom: string, args: Record<string, unknown> = {}) =>
  traiterApi(new Request(`https://crm.test/api/v1/outils/${nom}`, { method: "POST", headers: { authorization: `Bearer ${h.cle}` }, body: JSON.stringify(args) }), { type: "appel", nom }, T0);
const listeApi = async () =>
  ((await (await traiterApi(new Request("https://crm.test/api/v1/outils", { headers: { authorization: `Bearer ${h.cle}` } }), { type: "outils" }, T0)).json()) as { outils: { nom: string; description: string; parametres: unknown }[] }).outils;
/** Ce que voit le même administrateur connecté par OAuth (claude.ai) : /api/mcp passe pub = false pour un OAuth. */
const listeOAuth = async () =>
  ((await handle({ jsonrpc: "2.0", id: 1, method: "tools/list" }, false, { mode: "oauth", userId: "u_admin", nom: "Admin", orgId: h.org })) as { result: { tools: { name: string; description: string; inputSchema: unknown }[] } }).result.tools;

beforeEach(() => {
  vi.clearAllMocks();
  h.org = "org_principale";
  h.catalogue = [
    action({ nom: "test.lire", outil: "test_lire_dedie" }),
    action({ nom: "test.supprimer", categorie: "suppression" }),
    action({ nom: ENVOI_DIRECT, module: ENVOI_DIRECT.split(".")[0], categorie: "sortant" }),
    action({ nom: "rose.integration", categorie: "lecture", outil: "operatrice_integration_dedie", operateurSeulement: true }),
  ];
  h.db.membership.findFirst.mockResolvedValue({ role: "ADMIN", user: { id: "u_admin", name: "Admin", email: "a@x.test", active: true } });
});

describe("mêmes outils que le connecteur OAuth du même administrateur", () => {
  it.each(["org_principale", "org_b"])("organisation %s : liste de l'API = tools/list OAuth (noms, descriptions, schémas)", async (org) => {
    h.org = org;
    const api = await listeApi();
    const oauth = await listeOAuth();
    expect(api.map((o) => o.nom)).toEqual(oauth.map((t) => t.name));
    expect(api.map((o) => [o.description, o.parametres])).toEqual(oauth.map((t) => [t.description, t.inputSchema]));
    const noms = api.map((o) => o.nom);
    for (const n of ["actions_crm", "executer_action_crm", "executer_lot_crm", "test_lire_dedie", "send_quote"]) expect(noms, n).toContain(n);
    // Règles de l'opératrice identiques : SQL et intégrations de Exemple chez Exemple seulement.
    expect(noms.includes("requete_sql")).toBe(org === "org_principale");
    expect(noms.includes("operatrice_integration_dedie")).toBe(org === "org_principale");
  });

  it("outil de l'opératrice appelé depuis une autre entreprise → 404", async () => {
    h.org = "org_b";
    expect((await appel("requete_sql", { sql: "select 1" })).status).toBe(404);
    expect((await appel("operatrice_integration_dedie")).status).toBe(404);
  });

  it("action de lecture du pont : exécutée au nom du créateur de la clé", async () => {
    const r = await appel("executer_action_crm", { action: "test.lire", arguments: {} });
    expect(r.status).toBe(200);
    expect(h.catalogue[0]!.appeler).toHaveBeenCalledTimes(1);
  });
});

describe("approbation : rien n'est exécuté", () => {
  const sensibles = NEEDS_APPROVAL.filter((n) => MCP_TOOLS_BY_NAME.has(n));
  const espions = new Map<string, ReturnType<typeof vi.fn>>();
  for (const nom of sensibles) {
    const spy = vi.fn().mockResolvedValue({ ok: true, execute: nom });
    espions.set(nom, spy);
    MCP_TOOLS_BY_NAME.get(nom)!.handler = spy;
  }

  it.each(sensibles)("%s → 202 enAttente, ActionEnAttente au canal « api », handler jamais appelé", async (nom) => {
    const r = await appel(nom, { quoteId: "q1", invoiceId: "inv_1", confirme: true });
    expect(r.status).toBe(202);
    const c = (await r.json()) as { enAttente: boolean; actionId: string };
    expect(c).toMatchObject({ enAttente: true, actionId: "act_1" });
    expect(espions.get(nom)).not.toHaveBeenCalled();
    const data = (h.db.actionEnAttente.create.mock.calls[0] as unknown as [{ data: { canal: string; creeeParId: string; creeeParNom: string; organizationId: string } }])[0].data;
    expect(data).toMatchObject({ canal: "api", creeeParId: "u_admin", organizationId: "org_principale" });
    expect(data.creeeParNom).toContain("clé API « Essai »");
  });

  it("action sensible du pont (suppression) → 202, non exécutée", async () => {
    const r = await appel("executer_action_crm", { action: "test.supprimer", arguments: {} });
    expect(r.status).toBe(202);
    expect(h.catalogue[1]!.appeler).not.toHaveBeenCalled();
    expect((h.db.actionEnAttente.create.mock.calls[0] as unknown as [{ data: { outil: string } }])[0].data.outil).toBe("action:test.supprimer");
  });

  it("« envois directs de l'admin » : jamais par une clé, même du compte de l'admin → 202, non exécuté", async () => {
    const r = await appel("executer_action_crm", { action: ENVOI_DIRECT, arguments: {} });
    expect(r.status).toBe(202);
    expect(h.catalogue[2]!.appeler).not.toHaveBeenCalled();
  });

  it("lot (executer_lot_crm) : chaque appel repasse par l'approbation", async () => {
    const r = await appel("executer_lot_crm", { appels: [{ outil: "test.supprimer", arguments: {} }, { outil: ENVOI_DIRECT, arguments: {} }], arreterSurErreur: false });
    expect(r.status).toBe(200);
    expect(h.catalogue[1]!.appeler).not.toHaveBeenCalled();
    expect(h.catalogue[2]!.appeler).not.toHaveBeenCalled();
    expect(h.db.actionEnAttente.create).toHaveBeenCalledTimes(2);
  });
});

describe("TERMINAL du serveur : jamais joignable par l'API (décision de l'admin, 2026-11-21)", () => {
  it("aucun outil listé ne mène au terminal, et tout nom qui l'évoque → 404", async () => {
    for (const o of await listeApi()) expect(/terminal/i.test(`${o.nom} ${o.description}`), o.nom).toBe(false);
    for (const nom of ["terminal", "terminal_executer", "api_terminal", "terminal_bridge"]) expect((await appel(nom, { commande: "id" })).status, nom).toBe(404);
    const r = await appel("executer_action_crm", { action: "terminal.executer", arguments: { commande: "id" } });
    expect(r.status).toBe(400);
    expect(h.db.actionEnAttente.create).not.toHaveBeenCalled();
  });

  it("le code de l'API ne mène pas au terminal (lib/api-publique, app/api/v1)", () => {
    const SRC = path.resolve(__dirname, "../..");
    const fichiers = (d: string): string[] =>
      readdirSync(d).flatMap((n) => {
        const p = path.join(d, n);
        return statSync(p).isDirectory() ? fichiers(p) : /\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n) ? [p] : [];
      });
    const sources = [...fichiers(path.join(SRC, "lib/api-publique")), ...fichiers(path.join(SRC, "app/api/v1"))];
    expect(sources.length).toBeGreaterThan(3);
    for (const f of sources) {
      const s = readFileSync(f, "utf8");
      expect(/api\/terminal|terminal-bridge|\/terminal\b|from "[^"]*terminal[^"]*"|fetch\([^)]*terminal/i.test(s), `${f} mène au terminal`).toBe(false);
    }
  });
});
