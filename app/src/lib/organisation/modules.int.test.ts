import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { isEnabled, exigerModule } from "./modules";
import { prismaPourOrg } from "./contexte";
import { definirSurcharge, retirerSurcharge } from "@/lib/acces/administration";

afterAll(() => prisma.$disconnect());

const PAR = { id: "" };
/** Auteur des surcharges (AuditLog.userId : un vrai compte). */
async function auteur() {
  if (!PAR.id) PAR.id = (await prisma.user.upsert({ where: { email: "test-modules@test.local" }, update: {}, create: { email: "test-modules@test.local", name: "test-modules", passwordHash: "x", role: "SUPERADMIN" } })).id;
  return PAR;
}

describe("R11 — modules de l'étape 0, lus par hasFeature (module 13)", () => {
  it("alias de fonctions : surcharge par entreprise, sans effet sur une autre", async () => {
    await prisma.organization.create({ data: { id: "org_test_b", nom: "Entreprise B" } });
    // Exemple (plan OPERATEUR) : tout est inclus.
    expect(await isEnabled("org_principale", "fleet")).toBe(true);
    await definirSurcharge("org_test_b", "flotte", false, "test", await auteur());
    expect(await isEnabled("org_test_b", "fleet")).toBe(false);
    await expect(exigerModule("org_test_b", "fleet")).rejects.toThrow(/Fonction non incluse dans votre accès/);
    expect(await isEnabled("org_principale", "fleet")).toBe(true);
    // R12 : l'extension ne voit que les surcharges de son organisation.
    // (hors la surcharge « import_historique = false » de Exemple, posée par sa migration jusqu'au pilote)
    expect(await prismaPourOrg(prisma, "org_principale").organizationEntitlement.count({ where: { cle: { not: "import_historique" } } })).toBe(0);
    await retirerSurcharge("org_test_b", "flotte", await auteur());
    expect(await isEnabled("org_test_b", "fleet")).toBe(true); // BETA par défaut (aucun plan)
  });
});
