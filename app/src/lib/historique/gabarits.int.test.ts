/**
 * Gabarits de soumission d'après l'historique — base JETABLE (scripts/tests-integration.sh, aussi en crm_app avec
 * RLS_APP=1). Données inventées, aucun appel IA.
 *   - l'analyse PROPOSE les textes habituels (masqués) ; rien n'entre au gabarit de l'organisation sans acceptation ;
 *   - l'acceptation écrit dans GabaritSoumissionOrganisation de l'organisation SEULEMENT, avec provenance ;
 *   - « Retirer du catalogue » vide le champ ; une autre entreprise ne voit ni ne reçoit rien.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { accepterValeurs, analyserHistorique, propositionCourante } from "./estimateur-donnees";
import { retirerValeurs } from "./suivi";
import { historiqueValide } from "./donnees-test.int";

const H = "org_test_historique_gab";
const B = "org_test_historique_gab_b";
const UID = "utilisateur-test-gab";
const texte = (i: number) => `Soumission S-${i}\nClient : Paul Inventé\nCourriel : paul@exemple.test\n\nExclusions :\n• Permis municipal, si requis\n• Déplacement des services publics\n• Rencontre avec Mme Gagnon au 418 555-0142\n\nCette soumission est valide pour 45 jours.\nTotal : 7 000,00 $`;

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  for (const [id, nom] of [[H, "Entreprise gabarits (test)"], [B, "Entreprise B gabarits (test)"]]) await prisma.organization.upsert({ where: { id }, update: {}, create: { id, nom } });
  await prisma.user.upsert({ where: { id: UID }, update: {}, create: { id: UID, name: "Admin test gabarits", email: "admin-gab@exemple.test", passwordHash: "x" } });
  await historiqueValide(H, UID, { texte });
});

afterAll(async () => {
  await prisma.organization.deleteMany({ where: { id: { in: [H, B] } } });
  await prisma.user.deleteMany({ where: { id: UID } });
  await prisma.$disconnect();
});

describe("gabarits de soumission d'après l'historique", () => {
  let propositionId = "";
  it("l'analyse propose exclusions, validité et titres d'options, masqués ; rien n'est écrit au gabarit", async () => {
    const r = await analyserHistorique(H, UID, { avecIa: false });
    propositionId = r.propositionId;
    const c = await propositionCourante(H);
    const g = c!.valeurs.filter((v) => v.cibleType === "GabaritSoumission");
    expect(g.map((v) => v.champ).sort()).toEqual(["exclusionsParDefaut", "sectionsTypes", "validite"]);
    const excl = g.find((v) => v.champ === "exclusionsParDefaut")!;
    expect((excl.valeurProposee as { lignes: string[] }).lignes).toEqual(["Permis municipal, si requis", "Déplacement des services publics"]);
    const tout = JSON.stringify(g);
    for (const x of ["Paul", "Gagnon", "exemple.test", "418", "7 000"]) expect(tout).not.toContain(x);
    for (const o of [H, B]) expect(await prismaPourOrg(prisma, o).gabaritSoumissionOrganisation.count({ where: { organizationId: o } })).toBe(0);
  });

  it("une autre entreprise ne peut pas accepter ces valeurs", async () => {
    const c = await propositionCourante(H);
    const ids = c!.valeurs.filter((v) => v.cibleType === "GabaritSoumission").map((v) => v.id);
    await expect(accepterValeurs(B, UID, propositionId, ids)).rejects.toThrow();
    expect(await prismaPourOrg(prisma, B).gabaritSoumissionOrganisation.count({ where: { organizationId: B } })).toBe(0);
  });

  it("acceptation : le gabarit de l'organisation reçoit les textes, avec provenance", async () => {
    const c = await propositionCourante(H);
    const ids = c!.valeurs.filter((v) => v.cibleType === "GabaritSoumission").map((v) => v.id);
    const b = await accepterValeurs(H, UID, propositionId, ids);
    expect(b.gabarits).toBe(3);
    const g = await prismaPourOrg(prisma, H).gabaritSoumissionOrganisation.findFirst({ where: { organizationId: H, typeSoumission: "EXTERIEUR" } });
    expect(g).toMatchObject({ exclusionsParDefaut: ["Permis municipal, si requis", "Déplacement des services publics"], validite: "45 jours", sectionsTypes: ["Entrée de pavé"] });
    expect(await prismaPourOrg(prisma, H).provenanceHistorique.count({ where: { organizationId: H, cibleType: "GabaritSoumission" } })).toBe(3);
    expect(await prismaPourOrg(prisma, B).gabaritSoumissionOrganisation.count({ where: { organizationId: B } })).toBe(0);
  });

  it("retirer les textes : la ligne de gabarit disparaît quand plus rien n'y reste", async () => {
    const d = prismaPourOrg(prisma, H);
    const ids = (await d.propositionHistorique.findMany({ where: { organizationId: H, cibleType: "GabaritSoumission", statut: "ACCEPTEE" } })).map((v) => v.id);
    await retirerValeurs(H, UID, ids);
    expect(await d.gabaritSoumissionOrganisation.count({ where: { organizationId: H } })).toBe(0);
  });
});
