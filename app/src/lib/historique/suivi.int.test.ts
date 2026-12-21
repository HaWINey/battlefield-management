/**
 * Import de l'historique, lot H5 (suivi des valeurs acceptées) — base JETABLE (scripts/tests-integration.sh, aussi en
 * crm_app avec RLS_APP=1). Données inventées, aucun appel IA.
 *   - source rejetée / supprimée / nouvelle analyse → « À revoir », catalogue INCHANGÉ ;
 *   - garder, remplacer, retirer du catalogue ;
 *   - « Supprimer tout » : sans la case, les valeurs restent (historique supprimé) ; avec, le catalogue revient à avant ;
 *   - isolation : une autre entreprise ne voit ni ne décide rien.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { accepterValeurs, analyserHistorique, propositionCourante } from "./estimateur-donnees";
import { deciderDocument, supprimerDocument, supprimerToutHistorique } from "./revision-donnees";
import { garderValeurs, nombreARevoir, retirerValeurs, SuiviRefuse, valeursARevoir } from "./suivi";
import { catalogue, historiqueValide } from "./donnees-test.int";

const H = "org_test_historique_h5";
const B = "org_test_historique_b5";
const UID = "utilisateur-test-h5";
let ids: Awaited<ReturnType<typeof historiqueValide>>;

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  for (const [id, nom] of [[H, "Entreprise H5 (test)"], [B, "Entreprise B5 (test)"]]) await prisma.organization.upsert({ where: { id }, update: {}, create: { id, nom } });
  await prisma.user.upsert({ where: { id: UID }, update: {}, create: { id: UID, name: "Admin test H5", email: "admin-h5@exemple.test", passwordHash: "x" } });
  ids = await historiqueValide(H, UID);
});

afterAll(async () => {
  await prisma.organization.deleteMany({ where: { id: { in: [H, B] } } });
  await prisma.user.deleteMany({ where: { id: UID } });
  await prisma.$disconnect();
});

const d = () => prismaPourOrg(prisma, H);

describe("H5 — suivi des valeurs acceptées", () => {
  let catalogueAvantAcceptation: Awaited<ReturnType<typeof catalogue>>;

  it("acceptation de tout : les valeurs entrent avec leur provenance", async () => {
    catalogueAvantAcceptation = await catalogue(H);
    const r = await analyserHistorique(H, UID, { avecIa: false });
    const b = await accepterValeurs(H, UID, r.propositionId, "tout");
    expect(b.acceptees).toBeGreaterThan(0);
    expect((await catalogue(H)).provenances).toBeGreaterThan(0);
    expect(await nombreARevoir(H)).toBe(0);
  });

  it("une facture validée puis REJETÉE : le coût de la pierre passe « à revoir », le catalogue ne bouge pas", async () => {
    const avant = await catalogue(H);
    await deciderDocument(H, UID, ids.factures[0], "REJETE");
    const liste = await valeursARevoir(H);
    expect(liste.length).toBeGreaterThan(0);
    expect(liste.every((x) => x.valeur.statut === "A_REVOIR")).toBe(true);
    expect(liste.some((x) => x.valeur.cibleType === "Material" && /rejet/.test(x.valeur.raisonRevoir ?? ""))).toBe(true);
    expect(await catalogue(H)).toEqual(avant);
    // Une autre entreprise ne voit rien et ne peut rien garder.
    expect(await valeursARevoir(B)).toEqual([]);
    expect(await garderValeurs(B, UID, liste.map((x) => x.valeur.id))).toBe(0);
    expect(await nombreARevoir(H)).toBe(liste.length);
  });

  it("« Garder » : la valeur redevient acceptée, toujours au catalogue", async () => {
    const liste = await valeursARevoir(H);
    const n = await garderValeurs(H, UID, liste.map((x) => x.valeur.id));
    expect(n).toBe(liste.length);
    expect(await nombreARevoir(H)).toBe(0);
  });

  it("document SUPPRIMÉ : à revoir, puis « historique supprimé » quand plus aucune source n'existe", async () => {
    await deciderDocument(H, UID, ids.factures[0], "VALIDE");
    await supprimerDocument(H, ids.factures[0]);
    await supprimerDocument(H, ids.factures[1]);
    const liste = await valeursARevoir(H);
    const pierre = liste.find((x) => x.valeur.cibleType === "Material");
    expect(pierre?.valeur.raisonRevoir).toMatch(/supprim/);
    expect(pierre?.sourceSupprimee).toBe(true);
  });

  it("nouvelle analyse : une valeur que l'analyse ne confirme plus passe à revoir, et « Remplacer » la règle", async () => {
    // Les soumissions sont corrigées à la hausse (+30 % sur la main-d'œuvre) : le taux horaire vendu change.
    await d().ligneHistorique.updateMany({ where: { organizationId: H, nature: "MAIN_OEUVRE" }, data: { prixUnitaire: 100, taux: 100 } });
    const r = await analyserHistorique(H, UID, { avecIa: false });
    expect(r.aRevoir).toBeGreaterThan(0);
    const taux = (await valeursARevoir(H)).find((x) => x.valeur.cle === "politique:EXTERIEUR:tauxHoraireVendu");
    expect(taux?.valeur.raisonRevoir).toMatch(/nouvelle analyse propose/);
    expect(taux?.remplacante).not.toBeNull();
    await accepterValeurs(H, UID, r.propositionId, [taux!.remplacante!.id]);
    expect((await valeursARevoir(H)).some((x) => x.valeur.cle === "politique:EXTERIEUR:tauxHoraireVendu")).toBe(false);
    const actif = await d().pricingPolicy.findFirst({ where: { organizationId: H, typeSoumission: "EXTERIEUR", actif: true } });
    expect(Number(actif!.tauxHoraireVendu)).toBeGreaterThan(90);
  });

  it("« Retirer du catalogue » : le prix déduit ou facturé de la pierre disparaît (le poste type qui l'utilise bloque d'abord)", async () => {
    const liste = await valeursARevoir(H);
    const pierre = liste.find((x) => x.valeur.cibleType === "Material")!;
    const avant = await d().vendorPrice.count({ where: { organizationId: H } });
    const dependant = await d().propositionHistorique.findFirst({ where: { organizationId: H, statut: { in: ["ACCEPTEE", "A_REVOIR"] }, dependances: { has: pierre.valeur.cle! } } });
    if (dependant) {
      await expect(retirerValeurs(H, UID, [pierre.valeur.id])).rejects.toBeInstanceOf(SuiviRefuse);
      await retirerValeurs(H, UID, [pierre.valeur.id, dependant.id]);
    } else {
      await retirerValeurs(H, UID, [pierre.valeur.id]);
    }
    expect(await d().vendorPrice.count({ where: { organizationId: H } })).toBeLessThan(avant);
    const v = await d().propositionHistorique.findUnique({ where: { id: pierre.valeur.id } });
    expect(v?.statut).toBe("REFUSEE");
    expect(await d().provenanceHistorique.count({ where: { organizationId: H, propositionId: pierre.valeur.id } })).toBe(0);
    // Une autre entreprise ne peut rien retirer chez H.
    const autre = (await valeursARevoir(H))[0];
    if (autre) await expect(retirerValeurs(B, UID, [autre.valeur.id])).rejects.toBeInstanceOf(SuiviRefuse);
  });

  it("« Supprimer tout » SANS la case : les valeurs acceptées (et à revoir) restent, provenance « historique supprimé »", async () => {
    const avant = await catalogue(H);
    const nAcceptees = await d().propositionHistorique.count({ where: { organizationId: H, statut: { in: ["ACCEPTEE", "A_REVOIR"] } } });
    await supprimerToutHistorique(H);
    expect(await catalogue(H)).toEqual(avant);
    expect(await d().propositionHistorique.count({ where: { organizationId: H, statut: { in: ["ACCEPTEE", "A_REVOIR"] } } })).toBe(nAcceptees);
    expect(await d().provenanceHistorique.count({ where: { organizationId: H, sourceSupprimee: false } })).toBe(0);
  });

  it("« Supprimer tout » AVEC la case : le catalogue revient à son état d'avant l'historique, provenances comprises", async () => {
    // Nouvel historique, acceptation, puis effacement complet.
    await historiqueValide(H, UID);
    const r = await analyserHistorique(H, UID, { avecIa: false });
    await accepterValeurs(H, UID, r.propositionId, "tout");
    const res = await supprimerToutHistorique(H, { effacerValeurs: true });
    expect(res.valeursEffacees).toBeGreaterThan(0);
    const apres = await catalogue(H);
    expect(apres).toEqual({ ...catalogueAvantAcceptation, provenances: 0 });
    expect(await d().propositionHistorique.count({ where: { organizationId: H } })).toBe(0);
    expect(await d().propositionEstimateur.count({ where: { organizationId: H } })).toBe(0);
    expect((await propositionCourante(H))).toBeNull();
  });
});
