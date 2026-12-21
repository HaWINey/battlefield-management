/**
 * Lot H6 — exemples de l'historique pour l'IA : base JETABLE (scripts/tests-integration.sh, aussi en crm_app avec
 * RLS_APP=1). Deux entreprises aux historiques inventés et distinctifs : l'invite construite pour l'une ne contient
 * AUCUN libellé, montant ou identifiant de l'autre ; aucune soumission validée = aucun bloc (Exemple inchangée).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import { analyserHistorique } from "./estimateur-donnees";
import { blocHistoriquePourIa, exemplesHistorique } from "./exemples-ia";
import { historiqueValide } from "./donnees-test.int";

const A = "org_test_historique_ia_a";
const B = "org_test_historique_ia_b";
const UID = "utilisateur-test-ia";
const LIBELLE_A = "Pavé Zorglub posé";
const LIBELLE_B = "Dalle Quixote posée";

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  for (const [id, nom] of [[A, "Entreprise IA A (test)"], [B, "Entreprise IA B (test)"]]) await prisma.organization.upsert({ where: { id }, update: {}, create: { id, nom } });
  await prisma.user.upsert({ where: { id: UID }, update: {}, create: { id: UID, name: "Admin test IA", email: "admin-ia@exemple.test", passwordHash: "x" } });
  await historiqueValide(A, UID, { libellePave: LIBELLE_A, facteurPrix: 1.37 });
  await historiqueValide(B, UID, { libellePave: LIBELLE_B });
  await analyserHistorique(A, UID, { avecIa: false });
  await analyserHistorique(B, UID, { avecIa: false });
});

afterAll(async () => {
  await prisma.organization.deleteMany({ where: { id: { in: [A, B] } } });
  await prisma.user.deleteMany({ where: { id: UID } });
  await prisma.$disconnect();
});

describe("H6 — exemples pour l'IA, organisation par organisation", () => {
  it("B reçoit ses propres postes et fourchettes, rien de A (libellé, prix, identifiants)", async () => {
    const { bloc, jetons } = await blocHistoriquePourIa(B, "test", "entrée de pavé de 400 pi²", "EXTERIEUR", { fourchettes: true });
    expect(bloc).toContain(LIBELLE_B);
    expect(bloc).not.toContain("Zorglub");
    expect(bloc).not.toContain(A);
    // Prix de A (×1,37) : 14 × 1,37 = 19,18 $/pi² — absent ; aucun identifiant de pièce ou de document de A.
    expect(bloc).not.toMatch(/19,1\d/);
    const idsA = (await prismaPourOrg(prisma, A).documentHistorique.findMany({ where: { organizationId: A }, select: { id: true } })).map((x) => x.id);
    for (const id of idsA) expect(bloc).not.toContain(id);
    expect(jetons).toBeGreaterThan(0);
    expect(jetons).toBeLessThan(1000);
  });

  it("sans fourchettes (création par l'IA) : aucun montant ; jamais de nom de document", async () => {
    const { bloc } = await blocHistoriquePourIa(A, "test", "pavé", "EXTERIEUR", { fourchettes: false });
    expect(bloc).toContain(LIBELLE_A);
    expect(bloc).not.toMatch(/\$/);
    expect(bloc).not.toMatch(/S-\d\.pdf|F-\d\.pdf/);
  });

  it("fourchettes agrégées seulement (au moins 3 soumissions), jamais un prix de ligne", async () => {
    const ex = await exemplesHistorique(A, "pavé", "EXTERIEUR");
    expect(ex!.fourchettes.length).toBeGreaterThan(0);
    expect(ex!.fourchettes.every((f) => f.documents >= 3)).toBe(true);
    expect(JSON.stringify(ex!.exemples)).not.toMatch(/prix|montant|quantite/);
  });

  it("aucune soumission validée : aucun bloc (Exemple et toute nouvelle entreprise inchangées)", async () => {
    expect(await exemplesHistorique(ORG_OPERATEUR_ID, "pavé", "EXTERIEUR")).toBeNull();
    expect((await blocHistoriquePourIa(ORG_OPERATEUR_ID, "test", "pavé", null, { fourchettes: true })).bloc).toBe("");
  });
});
