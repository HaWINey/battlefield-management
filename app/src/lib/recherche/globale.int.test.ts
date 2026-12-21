/**
 * Recherche globale ⌘K (L3-06) sur base JETABLE (scripts/tests-integration.sh ; RLS_APP=1 pour la suite en crm_app) :
 * deux organisations avec les MÊMES noms et téléphones → jamais de résultat de l'autre ; sans accents, téléphone par
 * chiffres, contact lié, chargé de projet = ses projets seulement.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const orgActive = vi.hoisted(() => ({ id: "org_principale" }));
vi.mock("@/lib/organisation/contexte", async (orig) => ({ ...(await orig<typeof import("@/lib/organisation/contexte")>()), getOrgId: async () => orgActive.id }));

import { prisma, prismaPlateforme } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { chercherPartout } from "./globale";

const A = "org_principale";
const B = `org_recherche_${Date.now()}`;
const ids: Record<string, Record<string, string>> = { [A]: {}, [B]: {} };
let cpA = "";
const admin = { id: "admin-test", role: "ADMIN" as const };

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement.");
  await prismaPlateforme.organization.upsert({ where: { id: A }, update: {}, create: { id: A, nom: "Exemple (test)", estOperateur: true } });
  await prismaPlateforme.organization.create({ data: { id: B, nom: `Recherche ${B}` } });
  cpA = (await prisma.user.create({ data: { email: `cp-${B}@test.local`, name: "CP recherche", passwordHash: "x", role: "CHARGE_PROJET" } })).id;
  for (const org of [A, B]) {
    const db = prismaPourOrg(prisma, org);
    const client = await db.client.create({ data: { organizationId: org, name: "Rénald Lévesque", phone: "(418) 555-0199", address: "12 rue des Érables" } });
    const lead = await db.lead.create({ data: { organizationId: org, title: "Cuisine Gagnon", city: "Charlesbourg" } });
    await db.contact.create({ data: { organizationId: org, nom: "Mélanie Gagnon", telephone: "+1 418 555 0177", email: "melanie@exemple.test", leadId: lead.id } });
    const projet = await db.project.create({ data: { organizationId: org, name: "Chalet Lévesque", clientId: client.id, responsableId: org === A ? cpA : null } });
    const autre = await db.project.create({ data: { organizationId: org, name: "Chalet voisin", clientId: client.id } });
    ids[org] = { client: client.id, lead: lead.id, projet: projet.id, autre: autre.id };
  }
});

afterAll(async () => {
  orgActive.id = A;
  for (const org of [A, B]) {
    const db = prismaPourOrg(prisma, org);
    await db.project.deleteMany({ where: { id: { in: [ids[org].projet, ids[org].autre] } } });
    await db.contact.deleteMany({ where: { leadId: ids[org].lead } });
    await db.lead.deleteMany({ where: { id: ids[org].lead } });
    await db.client.deleteMany({ where: { id: ids[org].client } });
  }
  await prismaPlateforme.user.deleteMany({ where: { id: cpA } });
  await prismaPlateforme.organization.deleteMany({ where: { id: B } });
  await prisma.$disconnect();
  await prismaPlateforme.$disconnect();
});

const liens = (r: { href: string }[]) => r.map((x) => x.href);

describe("recherche globale, deux organisations", () => {
  it("sans accents : « levesque » trouve le client et le projet de l'organisation active seulement", async () => {
    for (const org of [A, B]) {
      orgActive.id = org;
      const autre = org === A ? B : A;
      const r = liens(await chercherPartout(admin, "levesque"));
      expect(r).toContain(`/clients/${ids[org].client}`);
      expect(r).toContain(`/projets/${ids[org].projet}`);
      expect(r).not.toContain(`/clients/${ids[autre].client}`);
      expect(r).not.toContain(`/projets/${ids[autre].projet}`);
    }
  });
  it("téléphone par chiffres (autre format) et contact lié au lead", async () => {
    orgActive.id = B;
    expect(liens(await chercherPartout(admin, "418-555-0199"))).toContain(`/clients/${ids[B].client}`);
    const r = liens(await chercherPartout(admin, "4185550177"));
    expect(r).toContain(`/leads/${ids[B].lead}`);
    expect(r).not.toContain(`/leads/${ids[A].lead}`);
  });
  it("adresse et plusieurs mots", async () => {
    orgActive.id = A;
    expect(liens(await chercherPartout(admin, "rue des erables"))).toContain(`/clients/${ids[A].client}`);
    expect(liens(await chercherPartout(admin, "cuisine charlesbourg"))).toContain(`/leads/${ids[A].lead}`);
    expect(liens(await chercherPartout(admin, "cuisine montreal"))).not.toContain(`/leads/${ids[A].lead}`);
  });
  it("chargé de projet : ses projets seulement, aucun client ni lead", async () => {
    orgActive.id = A;
    const r = await chercherPartout({ id: cpA, role: "CHARGE_PROJET" }, "chalet");
    expect(liens(r)).toEqual([`/projets/${ids[A].projet}`]);
  });
});
