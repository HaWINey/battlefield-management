/**
 * Connecteur Claude (MCP) PAR ORGANISATION — base JETABLE (scripts/tests-integration.sh ; RLS_APP=1 pour crm_app).
 * Décision de l'admin (2026-11-16) : le connecteur d'une entreprise ne voit QUE cette entreprise ; les outils branchés sur les
 * comptes de Exemple (marketing, ChatbotX, SQL libre) restent à l'organisation opératrice.
 */
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// tools/list charge le pont (actions serveur → lib/session → @/auth → next-auth, introuvable hors de Next) : même mock
// que les autres tests d'intégration qui touchent des actions (acces.int.test.ts). Aucune session : l'identité vient du jeton.
vi.mock("@/auth", () => ({ auth: async () => null, authBrut: async () => null }));
import { prisma, prismaPlateforme } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { emettreCode, echangerJeton, inscrireClient, utilisateurDuJeton, validerDemande } from "./oauth";
import { handle, neutraliserTexte, OUTILS_OPERATEUR } from "./serveur";
import { definirSurcharge } from "@/lib/acces/administration";

const A = "org_principale";
const B = `org_mcp_${Date.now()}`;
let adminB = "";
let adminA = "";
let clientId = "";
const REDIRECT = "https://claude.ai/api/mcp/auth_callback";
const VERIF = "verificateur-pkce-de-test-assez-long-pour-etre-valide-123456";
const DEFI = createHash("sha256").update(VERIF).digest("base64url");

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement.");
  process.env.AUTH_SECRET ??= "secret-de-test-mcp-par-organisation";
  process.env.AUTH_URL ??= "https://crm.example.com";
  await prismaPlateforme.organization.upsert({ where: { id: A }, update: {}, create: { id: A, nom: "Exemple (test)", estOperateur: true } });
  await prismaPlateforme.organization.create({ data: { id: B, nom: "Entreprise B (test)" } });
  const t = Date.now();
  adminB = (await prisma.user.create({ data: { email: `mcp-b-${t}@test.local`, name: "Admin B", passwordHash: "x", role: "ADMIN", memberships: { create: [{ organizationId: B, role: "ADMIN" }] } } })).id;
  adminA = (await prisma.user.create({ data: { email: `mcp-a-${t}@test.local`, name: "Admin A", passwordHash: "x", role: "SUPERADMIN", memberships: { create: [{ organizationId: A, role: "SUPERADMIN" }] } } })).id;
  // Module 13 R8 : le connecteur MCP est exclu du plan BETA ; l'admin l'inclut pour B (surcharge) pour ce test.
  await definirSurcharge(B, "mcp", true, "test du connecteur par organisation", { id: adminA });
  await prismaPourOrg(prisma, A).lead.create({ data: { organizationId: A, title: "Lead secret de Exemple MCP" } });
  await prismaPourOrg(prisma, B).lead.create({ data: { organizationId: B, title: "Lead de B MCP" } });
  const c = inscrireClient({ redirect_uris: [REDIRECT], client_name: "Claude" });
  if (!c.ok) throw new Error(c.description);
  clientId = c.client.client_id as string;
});

afterAll(async () => {
  await prismaPlateforme.user.deleteMany({ where: { id: { in: [adminA, adminB] } } });
  await prismaPlateforme.organization.deleteMany({ where: { id: B } });
  await prisma.$disconnect();
  await prismaPlateforme.$disconnect();
});

async function jetonPour(userId: string, orgId: string): Promise<string | null> {
  const v = validerDemande({ client_id: clientId, redirect_uri: REDIRECT, response_type: "code", code_challenge: DEFI, code_challenge_method: "S256" });
  if (!v.ok) throw new Error(v.message);
  const code = await emettreCode(v.d, userId, orgId);
  const r = await echangerJeton({ grant_type: "authorization_code", client_id: clientId, code, redirect_uri: REDIRECT, code_verifier: VERIF });
  return r.ok ? (r.corps.access_token as string) : null;
}

const appel = async (orgId: string, userId: string, method: string, params?: Record<string, unknown>) =>
  (await handle({ jsonrpc: "2.0", id: 1, method, params }, false, { mode: "oauth", userId, nom: "test", orgId })) as { result?: { tools?: { name: string; description: string }[]; content?: { text: string }[]; instructions?: string }; error?: { message: string } };

describe("jetons OAuth : une organisation par jeton", () => {
  it("l'ADMIN de B obtient un jeton de B ; le jeton dit B", async () => {
    const j = await jetonPour(adminB, B);
    expect(j).toBeTruthy();
    expect((await utilisateurDuJeton(j!))?.orgId).toBe(B);
  });

  it("l'ADMIN de B ne peut pas obtenir un jeton de Exemple (pas de Membership) ; Exemple ne peut pas viser B", async () => {
    expect(await jetonPour(adminB, A)).toBeNull();
    expect(await jetonPour(adminA, B)).toBeNull();
  });

  it("jeton de Exemple : organisation opératrice", async () => {
    const j = await jetonPour(adminA, A);
    expect((await utilisateurDuJeton(j!))?.orgId).toBe(A);
  });
});

describe("serveur MCP dans l'organisation du jeton", () => {
  it("B : outils de Exemple absents, aucune mention de Exemple ni de l'admin, consignes neutres", async () => {
    const r = await appel(B, adminB, "tools/list");
    const noms = r.result!.tools!.map((t) => t.name);
    for (const n of OUTILS_OPERATEUR) expect(noms).not.toContain(n);
    expect(noms).toContain("list_leads");
    expect(JSON.stringify(r.result)).not.toMatch(/\bOperatrice\b|\bAdmin\b/);
    const init = await appel(B, adminB, "initialize", {});
    expect(init.result!.instructions).toContain("Entreprise B (test)");
    expect(init.result!.instructions).not.toMatch(/\bOperatrice\b|\bAdmin\b/);
  });

  it("Exemple : tous ses outils, comme avant", async () => {
    const noms = (await appel(A, adminA, "tools/list")).result!.tools!.map((t) => t.name);
    expect(noms).toContain("requete_sql");
    expect(noms).toContain("chatbot_stats");
  });

  it("B : list_leads ne voit que B ; requete_sql refusé", async () => {
    const r = await appel(B, adminB, "tools/call", { name: "list_leads", arguments: {} });
    const texte = r.result!.content![0].text;
    expect(texte).toContain("Lead de B MCP");
    expect(texte).not.toContain("Lead secret de Exemple MCP");
    const sql = await appel(B, adminB, "tools/call", { name: "requete_sql", arguments: { sql: 'select title from "Lead"' } });
    expect(sql.error?.message).toMatch(/Outil inconnu/);
  });

  it("B : un outil sensible crée une demande dans B, sans mention de l'admin", async () => {
    const r = await appel(B, adminB, "tools/call", { name: "send_quote", arguments: { quoteId: "inexistant" } });
    const texte = r.result!.content![0].text;
    expect(texte).toMatch(/administrateur de l'entreprise/);
    expect(texte).not.toMatch(/\bAdmin\b/);
    expect(await prismaPourOrg(prisma, B).actionEnAttente.count({ where: { outil: "send_quote" } })).toBe(1);
    expect(await prismaPourOrg(prisma, A).actionEnAttente.count({ where: { creeeParId: adminB } })).toBe(0);
  });
});

describe("neutraliserTexte", () => {
  it("retire Exemple et l'admin", () => {
    expect(neutraliserTexte("Grille de prix de Exemple ; montrer à l'admin ; Exemple possède")).toBe("Grille de prix de l'entreprise ; montrer à l'utilisateur ; l'entreprise possède");
  });
  it("retire aussi l'admin, Jarvis, AccèsD, poste local, numéros de compte et de carte (audit 2e organisation, M8)", () => {
    const t = neutraliserTexte("Réservé à l'administrateur désigné. Courriel en tant que l'admin ; AccèsD Affaires / BNC depuis 012345-PCA vers VISA_1234 ; service du poste local ; (Jarvis, après approbation de l'admin) ; demande que l'admin approuve ; signé « Exemple » ; Alex");
    expect(t).not.toMatch(/\bExemple\b|\bAdmin\b|l'admin|Jarvis|Acc[èe]sD|poste local|Alex|\d{5,7}-[A-Z]{2,4}|VISA_\d{4}/i);
    expect(t).toContain("Réservé au responsable des finances");
    expect(t).toContain("qu'un administrateur de l'entreprise approuve");
  });
});
