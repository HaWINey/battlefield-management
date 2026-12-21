/**
 * L2A-14 — recherche d'un lead pour la création rapide de RDV, sur une base JETABLE (scripts/tests-integration.sh) :
 * un lead se retrouve par son téléphone, quel que soit le format tapé (la liste n'est plus limitée aux 100 derniers modifiés).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma, prismaPlateforme } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg } from "@/lib/organisation/contexte";
import { chercherLeadsPourRdv, filtreRechercheLead } from "./recherche-rdv";

const ORG = "org_principale";
const db = prismaPourOrg(prisma, ORG);

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  await prismaPlateforme.organization.upsert({ where: { id: ORG }, update: {}, create: { id: ORG, nom: "Exemple (test)", estOperateur: true } });
}, 120_000);

afterAll(() => prisma.$disconnect());

describe("L2A-14 — chercherLeadsPourRdv (base réelle)", () => {
  it("trouve un lead ancien par téléphone, dans n'importe quel format", async () => {
    const vieux = await db.lead.create({ data: { organizationId: ORG, title: "Lead ancien L2A-14", phone: "+14185550142" } });
    for (const q of ["418 555-0142", "4185550142", "+1 (418) 555-0142", "0142"]) {
      const r = await avecOrganisation(ORG, () => chercherLeadsPourRdv(q));
      expect(r.map((l) => l.id), q).toContain(vieux.id);
    }
  });

  it("trouve par nom (sans majuscules) et ignore les leads archivés", async () => {
    const archive = await db.lead.create({ data: { organizationId: ORG, title: "Gagnon archivé L2A-14", archivedAt: new Date() } });
    const actif = await db.lead.create({ data: { organizationId: ORG, title: "Gagnon actif L2A-14" } });
    const r = await avecOrganisation(ORG, () => chercherLeadsPourRdv("gagnon"));
    expect(r.map((l) => l.id)).toContain(actif.id);
    expect(r.map((l) => l.id)).not.toContain(archive.id);
  });

  it("requête trop courte : rien", async () => {
    expect(filtreRechercheLead(" a ")).toBeNull();
    expect(await avecOrganisation(ORG, () => chercherLeadsPourRdv("a"))).toEqual([]);
  });
});
