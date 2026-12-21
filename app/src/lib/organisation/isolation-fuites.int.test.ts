/**
 * Étape 7 T7.11 — fuites trouvées par le test de bout en bout (scripts/tests-isolation.sh) et corrigées ; base
 * JETABLE (scripts/tests-integration.sh). Chacune est nommée ici pour ne pas revenir.
 *  1. Listes d'utilisateurs (User = table de la PLATEFORME) : getUsersForSelect (équipe, planification, projets,
 *     clients, leads, tableau de bord…), /admin/utilisateurs, /documents montraient les comptes de TOUTES les
 *     organisations → filtrées par Membership actif de l'organisation active (membreDe).
 *  2. Actions sur un compte désigné par son id (admin/utilisateurs : modifier, mot de passe, activer) : l'ADMIN de B
 *     pouvait réinitialiser le mot de passe d'un compte de Exemple → utilisateurDeLOrganisation (introuvable sinon).
 *  3. Identité de l'entreprise : getIdentite() sans argument rendait TOUJOURS l'opératrice (nom de Exemple sur
 *     /marketing, /clients, /campagnes, courriels de soumission…) → organisation active. Passe 21 (audit M3) : sans
 *     session ni organisation posée, plus de repli implicite sur l'opératrice — en mode strict, l'appel lève
 *     ContexteOrganisationManquant (changement de comportement décidé ; chaque entrée pose son organisation).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma, prismaPlateforme } from "@/lib/prisma";
import { ContexteOrganisationManquant, avecOrganisation } from "./contexte";
import { getIdentite, viderCacheIdentite } from "./parametres";
import { utilisateurDeLOrganisation } from "./membres";
import { getUsersForSelect } from "@/lib/queries";

const A = "org_principale";
const B = "org_t711_fuites";
const s = Date.now().toString(36);
let uA = "";
let uB = "";

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  await prismaPlateforme.organization.create({ data: { id: B, nom: `Fuites T7.11 ${s}`, settings: { create: { raisonSociale: "B inc.", nomCommercial: "Entreprise B T7.11" } } } });
  uA = (await prisma.user.create({ data: { email: `fa-${s}@test.local`, name: "Compte de Exemple T7.11", passwordHash: "x", role: "ADMIN", memberships: { create: [{ organizationId: A, role: "ADMIN" }] } } })).id;
  uB = (await prisma.user.create({ data: { email: `fb-${s}@test.local`, name: "Compte de B T7.11", passwordHash: "x", role: "ADMIN", memberships: { create: [{ organizationId: B, role: "ADMIN" }] } } })).id;
  viderCacheIdentite();
});

afterAll(async () => {
  await prisma.user.deleteMany({ where: { id: { in: [uA, uB] } } });
  await prisma.organization.deleteMany({ where: { id: B } });
  viderCacheIdentite();
  await prisma.$disconnect();
});

describe("T7.11 — fuites corrigées", () => {
  it("1. getUsersForSelect : seulement les membres de l'organisation active", async () => {
    const vusB = (await avecOrganisation(B, () => getUsersForSelect())).map((u) => u.id);
    expect(vusB).toContain(uB);
    expect(vusB).not.toContain(uA);
    const vusA = (await avecOrganisation(A, () => getUsersForSelect())).map((u) => u.id);
    expect(vusA).toContain(uA);
    expect(vusA).not.toContain(uB);
  });
  it("2. utilisateurDeLOrganisation : le compte d'une autre organisation est introuvable", async () => {
    expect(await avecOrganisation(B, () => utilisateurDeLOrganisation(uA))).toBeNull();
    expect((await avecOrganisation(B, () => utilisateurDeLOrganisation(uB)))?.id).toBe(uB);
    expect((await avecOrganisation(A, () => utilisateurDeLOrganisation(uA)))?.id).toBe(uA);
  });
  it("3. getIdentite() : identité de l'organisation active ; sans contexte, en mode strict : erreur (plus de repli sur l'opératrice)", async () => {
    expect((await avecOrganisation(B, () => getIdentite())).nom).toBe("Entreprise B T7.11");
    const rose = await getIdentite(A);
    expect((await avecOrganisation(A, () => getIdentite())).nom).toBe(rose.nom);
    const avant = process.env.ORG_REPLI_OPERATRICE;
    process.env.ORG_REPLI_OPERATRICE = "strict";
    try {
      await expect(getIdentite()).rejects.toBeInstanceOf(ContexteOrganisationManquant);
    } finally {
      if (avant === undefined) delete process.env.ORG_REPLI_OPERATRICE;
      else process.env.ORG_REPLI_OPERATRICE = avant;
    }
  });
});
