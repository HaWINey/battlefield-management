/**
 * Module 13 T13.3–T13.4 — fonctions (entitlements) et quotas. Base JETABLE (scripts/tests-integration.sh ; RLS_APP=1 :
 * l'app en crm_app). Deux organisations : Exemple (opératrice, plan OPERATEUR) et B (plan BETA).
 *   - R6 : fonction désactivée → refus côté serveur même appelée directement (action, route d'API, outil MCP, job, page) ;
 *   - R10 : budget IA atteint → refusé AVANT l'appel (aucun fetch) ; appels/jour ;
 *   - R9 : stockage plein → « Espace plein », suppression et recalcul ;
 *   - envois : courriels/jour, textos/mois ;
 *   - Exemple : tout permis, aucun comptage, aucune ligne créée ; isolation entre organisations.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

vi.mock("@/auth", () => ({ auth: async () => ({ user: { id: "utilisateur-test-acces", role: "ADMIN" } }), authBrut: async () => null }));

import { prisma, prismaPlateforme } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg } from "@/lib/organisation/contexte";
import { action } from "@/server/action";
import { droitsDe, hasFeature, invaliderDroits } from "./droits";
import { definirSurcharge, retirerSurcharge, attribuerPlan, creerPlan, modifierPlan, supprimerPlan } from "./administration";
import { refusFonction } from "./garde";
import { CLES_FONCTIONS, CLES_LIMITES, MESSAGE_FONCTION_NON_INCLUSE } from "./fonctions";
import { lireCompteur, reserver, reserverCourriel, verifierAppelIa } from "./quotas";
import { recalculerStockage, usageOctets } from "./stockage";
import { appelOpenRouterChat } from "@/lib/llm";
import { stockage, nouvelleCle } from "@/lib/storage";
import { handle } from "@/lib/mcp/serveur";
import { executerJobsDus } from "@/lib/jobs/executer";
import { GardeFonction } from "@/components/acces/garde-fonction";
import { liensMasques } from "./menu";

const A = "org_principale";
const B = `org_acces_${Date.now()}`;
const PAR = { id: "", name: "Test accès" };
let dossier: string;
const ancienUpload = process.env.UPLOAD_DIR;

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement.");
  dossier = await mkdtemp(path.join(tmpdir(), "acces-"));
  process.env.UPLOAD_DIR = dossier;
  process.env.STORAGE_DRIVER = "local";
  await prismaPlateforme.organization.upsert({ where: { id: A }, update: {}, create: { id: A, nom: "Exemple (test)", estOperateur: true } });
  await prismaPlateforme.organization.create({ data: { id: B, nom: "Entreprise B (accès)", planId: "plan_beta" } });
  PAR.id = (await prismaPlateforme.user.create({ data: { email: `acces-${Date.now()}@test.local`, name: "Test accès", passwordHash: "x", role: "SUPERADMIN" } })).id;
});

afterAll(async () => {
  process.env.UPLOAD_DIR = ancienUpload;
  await rm(dossier, { recursive: true, force: true });
  await prismaPlateforme.organization.deleteMany({ where: { id: B } });
  await prismaPourOrg(prisma, A).auditLog.deleteMany({ where: { userId: PAR.id } });
  await prismaPlateforme.user.deleteMany({ where: { id: PAR.id } });
  await prisma.$disconnect();
});

beforeEach(() => invaliderDroits());

describe("Migration et plans de départ", () => {
  it("Exemple = plan OPERATEUR : toutes les fonctions, aucune limite", async () => {
    const org = await prisma.organization.findUniqueOrThrow({ where: { id: A }, select: { plan: { select: { code: true, illimite: true } } } });
    expect(org.plan).toEqual({ code: "OPERATEUR", illimite: true });
    const d = await droitsDe(A);
    // Sauf import_historique : surcharge « false » posée par sa migration jusqu'au pilote (rien ne change pour Exemple).
    for (const c of CLES_FONCTIONS) expect(d.features[c], c).toBe(c !== "import_historique");
    for (const c of CLES_LIMITES) expect(d.limites[c], c).toBeNull();
    expect(await liensMasques(A)).toEqual([]);
  });

  it("B = plan BETA (R8) : sans mcp, réceptionniste, RBQ, permis, API ; stockage 15 Go", async () => {
    const d = await droitsDe(B);
    expect(d.planCode).toBe("BETA");
    for (const c of ["ia_receptionniste", "scraping_entreprises_rbq", "scraping_permis", "api_publique"] as const) expect(d.features[c]).toBe(false);
    expect(d.features.comptabilite).toBe(true);
    expect(d.limites.stockageGo).toBe(15);
    // Exclues du BETA : lisibles (R7), sauf celles sans lecture (SANS_LECTURE) et le catalogue / marketing de Exemple.
    // + /terrain, /porte-a-porte (porte_a_porte exclue de BETA, sans lecture seule) ; /pubs, /rendement (pages de site_web,
    // SANS_LECTURE) — liste périmée depuis le 2026-11-21 / 2026-12-17, mise à jour par l'audit 2e organisation (lot 6).
    const BETA_MASQUES = ["/catalogue", "/marketing", "/porte-a-porte", "/publier", "/pubs", "/rendement", "/site-web", "/terrain"];
    expect((await liensMasques(B)).sort()).toEqual(BETA_MASQUES);
    await definirSurcharge(B, "ia_assistant", false, null, PAR);
    expect((await liensMasques(B)).sort()).toEqual(BETA_MASQUES); // ia_assistant ne garde plus aucune entrée de menu
    await retirerSurcharge(B, "ia_assistant", PAR);
  });
});

describe("R6 — surcharges, cache et isolation", () => {
  it("surcharge de B : prime sur le plan, invalide le cache, n'atteint jamais Exemple ; retour au plan", async () => {
    expect(await hasFeature(B, "comptabilite")).toBe(true); // mis en cache
    await definirSurcharge(B, "comptabilite", false, "essai", PAR);
    expect(await hasFeature(B, "comptabilite")).toBe(false); // cache vidé par la modification
    expect(await hasFeature(A, "comptabilite")).toBe(true);
    expect(await prismaPourOrg(prisma, A).organizationEntitlement.count({ where: { cle: { not: "import_historique" } } })).toBe(0);
    expect((await prismaPourOrg(prisma, B).auditLog.findFirst({ where: { userId: PAR.id }, orderBy: { createdAt: "desc" } }))?.summary).toMatch(/comptabilite = false/);
    await retirerSurcharge(B, "comptabilite", PAR);
    expect(await hasFeature(B, "comptabilite")).toBe(true);
  });

  it("valeurs refusées : stockage au-delà de 15 Go, type invalide, clé inconnue", async () => {
    await expect(definirSurcharge(B, "stockageGo", 20, null, PAR)).rejects.toThrow(/plafond/);
    await expect(definirSurcharge(B, "stockageGo", null, null, PAR)).rejects.toThrow(/plafond/);
    await expect(definirSurcharge(B, "mcp", 1, null, PAR)).rejects.toThrow(/oui ou non/);
    await expect(definirSurcharge(B, "nimporte", true, null, PAR)).rejects.toThrow(/inconnue/);
  });

  it("plans : création, attribution, modification (cache vidé), OPERATEUR protégé, suppression → désactivation si attribué", async () => {
    const id = await creerPlan({ code: "essai_t", nom: "Essai", features: { crm: true }, limites: { stockageGo: 2 } });
    const C = `${B}_c`;
    await prismaPlateforme.organization.create({ data: { id: C, nom: "C (plans)" } });
    await attribuerPlan(C, id, PAR);
    expect(await hasFeature(C, "comptabilite")).toBe(false);
    expect((await droitsDe(C)).limites.stockageGo).toBe(2);
    await expect(modifierPlan(id, { code: "ESSAI_T", nom: "Essai", features: {}, limites: { stockageGo: 99 } })).rejects.toThrow(/au plus 15 Go/);
    await modifierPlan(id, { code: "ESSAI_T", nom: "Essai", features: { crm: true, comptabilite: true }, limites: { stockageGo: 10 } });
    expect(await hasFeature(C, "comptabilite")).toBe(true);
    expect((await droitsDe(C)).limites.stockageGo).toBe(10);
    const op = await prisma.plan.findUniqueOrThrow({ where: { code: "OPERATEUR" } });
    await expect(modifierPlan(op.id, { code: "OPERATEUR", nom: "x", features: {}, limites: {}, illimite: false })).rejects.toThrow(/reste illimité/);
    expect(await supprimerPlan(id)).toBe("desactive");
    await prismaPlateforme.organization.delete({ where: { id: C } });
    expect(await supprimerPlan(id)).toBe("supprime");
  });
});

describe("R6 — refus côté serveur (403 « Fonction non incluse dans votre accès »)", () => {
  const essai = action({ nom: "comptabilite.essaiAcces", roles: ["ADMIN"] }, () => async () => ({ ok: true }));

  it("action serveur appelée directement : refusée pour B, permise pour Exemple", async () => {
    await definirSurcharge(B, "comptabilite", false, null, PAR);
    expect(await avecOrganisation(B, () => essai())).toEqual({ ok: false, error: MESSAGE_FONCTION_NON_INCLUSE });
    expect(await avecOrganisation(A, () => essai())).toEqual({ ok: true });
    await retirerSurcharge(B, "comptabilite", PAR);
    expect(await avecOrganisation(B, () => essai())).toEqual({ ok: true });
  });

  it("route d'API : 403 pour B (fonction exclue du BETA), rien pour Exemple ; lecture seule = GET permis", async () => {
    const { POST } = await import("@/app/api/leads/scrape/route");
    const r = await avecOrganisation(B, () => POST(new Request("http://local/api/leads/scrape", { method: "POST", body: "{}" })));
    expect(r.status).toBe(403);
    expect(await r.json()).toMatchObject({ error: MESSAGE_FONCTION_NON_INCLUSE, fonction: "scraping_entreprises_rbq" });
    expect(await avecOrganisation(A, () => refusFonction("scraping_entreprises_rbq", new Request("http://x", { method: "POST" })))).toBeNull();
    await definirSurcharge(B, "fiches", false, null, PAR);
    expect(await avecOrganisation(B, () => refusFonction("fiches", new Request("http://x")))).toBeNull(); // GET : lecture seule
    expect((await avecOrganisation(B, () => refusFonction("fiches", new Request("http://x", { method: "POST" }))))?.status).toBe(403);
    await definirSurcharge(B, "ia_ocr_documents", false, null, PAR);
    expect((await avecOrganisation(B, () => refusFonction("ia_ocr_documents", new Request("http://x"))))?.status).toBe(403); // sans lecture seule
    await retirerSurcharge(B, "fiches", PAR);
    await retirerSurcharge(B, "ia_ocr_documents", PAR);
  });

  it("page : refusée, en lecture seule (bandeau), ou rendu inchangé", async () => {
    await definirSurcharge(B, "ia_receptionniste", false, null, PAR);
    await definirSurcharge(B, "comptabilite", false, null, PAR);
    const refusee = (await avecOrganisation(B, () => GardeFonction({ cle: "ia_receptionniste", children: "contenu" }))) as { props: Record<string, unknown> };
    expect(refusee.props["data-fonction-refusee"]).toBe("ia_receptionniste");
    const lecture = JSON.stringify(await avecOrganisation(B, () => GardeFonction({ cle: "comptabilite", children: "contenu" })));
    expect(lecture).toContain("data-fonction-lecture-seule");
    expect(lecture).toContain("contenu");
    const orgOp = JSON.stringify(await avecOrganisation(A, () => GardeFonction({ cle: "comptabilite", children: "contenu" })));
    expect(orgOp).not.toContain("data-fonction");
    await retirerSurcharge(B, "comptabilite", PAR);
  });

  it("outil MCP : connecteur retiré (surcharge) → refusé ; inclus (BETA, décision de l'admin) → outils du module seulement ; Exemple : tous", async () => {
    const accesB = { mode: "oauth" as const, userId: "u", nom: "B", orgId: B };
    const appel = (name: string) => handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: {} } }, false, accesB);
    const liste = async (a: Parameters<typeof handle>[2]) =>
      ((await handle({ jsonrpc: "2.0", id: 1, method: "tools/list" }, false, a)) as { result: { tools: { name: string }[] } }).result.tools.map((t) => t.name);
    await definirSurcharge(B, "mcp", false, "essai", PAR);
    expect(await appel("list_projects")).toMatchObject({ error: { code: -32003, message: MESSAGE_FONCTION_NON_INCLUSE } });
    expect(await liste(accesB)).toEqual([]);
    await retirerSurcharge(B, "mcp", PAR); // BETA inclut le connecteur
    await definirSurcharge(B, "projets", false, null, PAR);
    expect(await appel("list_projects")).toMatchObject({ error: { code: -32003 } });
    const outilsB = await liste(accesB);
    expect(outilsB).not.toContain("list_projects");
    expect(outilsB).toContain("search_clients");
    expect(await appel("search_clients")).toHaveProperty("result");
    const outilsOperatrice = await liste({ mode: "jeton" });
    expect(outilsOperatrice).toContain("list_projects");
    expect(outilsOperatrice).toContain("requete_sql");
    await retirerSurcharge(B, "projets", PAR);
  });

  it("job : fonction non incluse → FAILED tout de suite (aucun réessai), message clair", async () => {
    await definirSurcharge(B, "campagnes_courriel", false, null, PAR);
    const job = await prismaPourOrg(prisma, B).scheduledJob.create({ data: { organizationId: B, type: "CAMPAGNE", runAt: new Date(Date.now() - 60_000), payload: { acces: true } } });
    await executerJobsDus(50);
    const [j] = await prismaPlateforme.$queryRaw<{ status: string; erreur: string | null }[]>`
      SELECT status, payload->>'_erreur' AS erreur FROM "ScheduledJob" WHERE id = ${job.id}`;
    expect(j.status).toBe("FAILED");
    expect(j.erreur).toMatch(/Fonction non incluse/);
    await retirerSurcharge(B, "campagnes_courriel", PAR);
  });
});

describe("R10 — IA : refusée AVANT l'appel", () => {
  const ancienFetch = globalThis.fetch;
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: "ok" }, finish_reason: "stop" }], usage: { cost: 0.5 } }), { status: 200 }));
  beforeAll(() => {
    process.env.OPENROUTER_API_KEY ??= "cle-de-test";
    globalThis.fetch = fetchMock as unknown as typeof fetch;
  });
  afterAll(() => {
    globalThis.fetch = ancienFetch;
  });
  const appeler = () => appelOpenRouterChat({ outil: "estimation-ia", model: "m", messages: [{ role: "user", content: "x" }], maxTokens: 10 });

  it("budget du mois atteint → QuotaDepasse, aucun fetch, aucun coût ; Exemple non touchée", async () => {
    const mois = new Date().toISOString().slice(0, 7);
    await prismaPourOrg(prisma, B).appSetting.upsert({
      where: { organizationId_key: { organizationId: B, key: `ia:cout:${mois}` } },
      create: { organizationId: B, key: `ia:cout:${mois}`, value: "25" },
      update: { value: "25" },
    });
    fetchMock.mockClear();
    await expect(avecOrganisation(B, appeler)).rejects.toThrow(/Budget IA du mois atteint/);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(await lireCompteur(B, "ia:appels")).toBe(0);
    // Exemple : aucune limite, l'appel part, aucun compteur.
    await avecOrganisation(A, appeler);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await prismaPourOrg(prisma, A).compteurUsage.count()).toBe(0);
    await prismaPourOrg(prisma, B).appSetting.deleteMany({ where: { key: { startsWith: "ia:cout:" } } });
  });

  it("fonction IA de l'outil désactivée → refusée avant l'appel ; appels par jour comptés et plafonnés", async () => {
    await definirSurcharge(B, "ia_brouillon_soumission", false, null, PAR);
    fetchMock.mockClear();
    await expect(avecOrganisation(B, appeler)).rejects.toThrow(MESSAGE_FONCTION_NON_INCLUSE);
    expect(fetchMock).not.toHaveBeenCalled();
    await retirerSurcharge(B, "ia_brouillon_soumission", PAR);
    await definirSurcharge(B, "iaAppelsParJour", 1, null, PAR);
    await avecOrganisation(B, appeler);
    expect(await lireCompteur(B, "ia:appels")).toBe(1);
    await expect(avecOrganisation(B, appeler)).rejects.toThrow(/1 appels IA par jour/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await expect(avecOrganisation(B, () => verifierAppelIa(null))).rejects.toThrow(/Limite atteinte/);
    await retirerSurcharge(B, "iaAppelsParJour", PAR);
    await prismaPourOrg(prisma, B).appSetting.deleteMany({ where: { key: { startsWith: "ia:cout:" } } });
  });
});

describe("Envois et isolation des compteurs", () => {
  it("courriels par jour : la limite de B refuse ; Exemple n'a ni limite ni compteur", async () => {
    await definirSurcharge(B, "courrielsParJour", 2, null, PAR);
    await reserverCourriel(B);
    await reserverCourriel(B);
    await expect(reserverCourriel(B)).rejects.toThrow(/2 courriels par jour/);
    expect(await lireCompteur(B, "courriels")).toBe(2);
    for (let i = 0; i < 5; i++) await reserverCourriel(A);
    expect(await lireCompteur(A, "courriels")).toBe(0);
    expect(await prismaPourOrg(prisma, A).compteurUsage.count()).toBe(0);
    await retirerSurcharge(B, "courrielsParJour", PAR);
  });

  it("textos par mois et fonction textos", async () => {
    await definirSurcharge(B, "textosParMois", 1, null, PAR);
    await reserver("textos", 1, B);
    await expect(reserver("textos", 1, B)).rejects.toThrow(/1 textos ce mois-ci/);
    await retirerSurcharge(B, "textosParMois", PAR);
  });
});

describe("R9 — stockage", () => {
  it("Exemple : aucune limite, aucune ligne StorageUsage", async () => {
    await avecOrganisation(A, async () => {
      const cle = await nouvelleCle(`acces-${Date.now()}.bin`);
      await stockage().put(cle, Buffer.alloc(2000));
      await stockage().delete(cle);
    });
    expect(await prismaPourOrg(prisma, A).storageUsage.count()).toBe(0);
  });

  it("B : écriture comptée, « Espace plein » au-delà, taille max, suppression décomptée, recalcul corrige l'écart", async () => {
    await definirSurcharge(B, "stockageGo", 3000 / 1024 ** 3, "petit quota de test", PAR); // ≈ 3000 octets
    const cles = await avecOrganisation(B, async () => {
      const c1 = await nouvelleCle("acces-1.bin");
      const c2 = await nouvelleCle("acces-2.bin");
      await stockage().put(c1, Buffer.alloc(2000));
      expect(await usageOctets(B)).toBe(2000);
      await expect(stockage().put(c2, Buffer.alloc(2000))).rejects.toThrow(/Espace plein/);
      expect(await stockage().exists(c2)).toBe(false);
      await stockage().put(c1, Buffer.alloc(2500)); // écrasement : seul l'écart compte
      expect(await usageOctets(B)).toBe(2500);
      return { c1, c2 };
    });
    await definirSurcharge(B, "tailleMaxFichierMo", 1000 / 1024 ** 2, null, PAR);
    await expect(avecOrganisation(B, () => stockage().put(cles.c2, Buffer.alloc(1200)))).rejects.toThrow(/trop volumineux/);
    await retirerSurcharge(B, "tailleMaxFichierMo", PAR);
    await avecOrganisation(B, () => stockage().delete(cles.c1));
    expect(await usageOctets(B)).toBe(0);
    await avecOrganisation(B, () => stockage().put(cles.c2, Buffer.alloc(700)));
    await prismaPourOrg(prisma, B).storageUsage.update({ where: { organizationId: B }, data: { octetsUtilises: 999_999n } });
    expect(await recalculerStockage(B)).toEqual({ avant: 999_999, apres: 700 });
    expect(await usageOctets(B)).toBe(700);
    expect((await prismaPourOrg(prisma, B).storageUsage.findUniqueOrThrow({ where: { organizationId: B } })).recalculeLe).not.toBeNull();
    await retirerSurcharge(B, "stockageGo", PAR);
  });
});
