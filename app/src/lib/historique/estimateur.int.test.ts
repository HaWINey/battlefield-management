/**
 * Import de l'historique, lot H4 (postes, repères, proposition d'estimateur) — base JETABLE (scripts/tests-integration.sh,
 * aussi en crm_app avec RLS_APP=1). Données inventées écrites directement comme « validées » (H3 testé ailleurs), aucun
 * appel IA (avecIa: false).
 *   - analyse : postes, lignes reliées, proposition CONSTRUIRE (catalogue vide) + validation ; RIEN au catalogue ;
 *   - acceptation : écrit dans les vraies tables de l'estimateur de l'organisation SEULEMENT, avec provenance ;
 *   - ré-analyse : nouvelle version (ADAPTER), l'ancienne est remplacée ;
 *   - isolation : une autre entreprise ne voit, n'accepte et ne refuse rien ; Exemple (opératrice) inchangée.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import { chargerCatalogue } from "@/lib/estimate/charger";
import { estimer } from "@/lib/estimate/engine";
import {
  accepterValeurs, analyserHistorique, enregistrerIndice, indicesPrix, propositionCourante, PropositionRefusee, refuserValeurs, reperesEditeur,
} from "./estimateur-donnees";

const H = "org_test_historique_h4";
const B = "org_test_historique_b4";
const UID = "utilisateur-test-h4";
const SERIE_TEST = "TEST_H4";

/** Compteurs du catalogue de l'estimateur d'une organisation. */
async function catalogue(org: string) {
  const d = prismaPourOrg(prisma, org);
  const [politiques, actives, materiaux, prix, taches, assemblages, lignes, provenances] = await Promise.all([
    d.pricingPolicy.count({ where: { organizationId: org } }), d.pricingPolicy.count({ where: { organizationId: org, actif: true } }),
    d.material.count({ where: { organizationId: org } }), d.vendorPrice.count({ where: { organizationId: org } }),
    d.workTask.count({ where: { organizationId: org } }), d.assembly.count({ where: { organizationId: org } }),
    d.assemblyLine.count({ where: { organizationId: org } }), d.provenanceHistorique.count({ where: { organizationId: org } }),
  ]);
  return { politiques, actives, materiaux, prix, taches, assemblages, lignes, provenances };
}

/** Historique validé inventé : 5 soumissions de pavage (±3 %), 2 factures de pierre, 1 rapport (3 observations). */
async function historiqueValide(org: string) {
  const d = prismaPourOrg(prisma, org);
  const lot = await d.importHistorique.create({ data: { organizationId: org, nom: "Lot H4", statut: "TERMINE", creeParId: UID } });
  let k = 0;
  const doc = async (nom: string) => d.documentHistorique.create({
    data: { organizationId: org, importId: lot.id, nom, taille: 100, sha256: `${org}-${nom}-${++k}`, statut: "VALIDE", typeDetecte: "SOUMISSION", revuParId: UID, revuLe: new Date(), creeParId: UID },
  });
  const v = [1, 1.02, 0.98, 1.03, 0.97];
  for (const [i, f] of v.entries()) {
    const dd = await doc(`S-${i + 1}.pdf`);
    const lignes = [
      { description: i % 2 ? "Pose de pavé uni" : "Pavés unis posés", quantite: 400 + 50 * i, unite: "pi2", uniteBrute: "pi²", prixUnitaire: 14 * f, nature: "INCONNUE" as const, categorie: "PAVAGE" },
      { description: "Bordure de béton", quantite: 80, unite: "pi_lin", uniteBrute: "pi lin.", prixUnitaire: 10 * f, nature: "INCONNUE" as const, categorie: "PAVAGE" },
      { description: "Main-d'oeuvre", quantite: 16, unite: "heure", uniteBrute: "h", prixUnitaire: 75 * f, taux: 75 * f, nature: "MAIN_OEUVRE" as const, categorie: "PAVAGE" },
      { description: "Pierre concassée 0-3/4", quantite: 20, unite: "tonne", uniteBrute: "t", prixUnitaire: 45 * f, nature: "MATERIAU" as const, categorie: "PAVAGE" },
    ].map((l, ordre) => ({ ...l, ordre, organizationId: org, montant: Math.round(l.quantite * l.prixUnitaire * 100) / 100 }));
    const sousTotal = lignes.reduce((s, l) => s + l.montant, 0);
    await d.pieceHistorique.create({
      data: {
        organizationId: org, documentId: dd.id, typeDocument: "SOUMISSION", source: "MANUEL", statut: "VALIDE", valideParId: UID, valideLe: new Date(),
        date: new Date(`2026-0${i + 2}-10`), typeSoumission: "EXTERIEUR", categorie: "PAVAGE", sousTotal, total: sousTotal * 1.14975, issue: "GAGNEE", ville: "Québec",
        lignes: { create: lignes },
      },
    });
  }
  for (const [i, date] of ["2026-03-01", "2026-06-01"].entries()) {
    const dd = await doc(`F-${i + 1}.pdf`);
    await d.pieceHistorique.create({
      data: {
        organizationId: org, documentId: dd.id, typeDocument: "FACTURE_FOURNISSEUR", source: "MANUEL", statut: "VALIDE", date: new Date(date), fournisseur: "Carrière inventée",
        lignes: { create: [{ organizationId: org, ordre: 0, description: "Pierre concassée 0-3/4", quantite: 25, unite: "tonne", prixUnitaire: 30, montant: 750, nature: "MATERIAU", categorie: "PAVAGE" }] },
      },
    });
  }
  const rap = await doc("Rapport-1.pdf");
  for (const [i, [q, h]] of [[300, 12], [280, 11], [320, 12.5]].entries()) {
    await d.observationHistorique.create({ data: { organizationId: org, documentId: rap.id, tache: "Pose de pavé", quantite: q, unite: "pi²", heuresPersonne: h, date: new Date(`2026-0${i + 4}-01`), statut: "VALIDE" } });
  }
}

let roseAvant: Awaited<ReturnType<typeof catalogue>>;

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  for (const [id, nom] of [[H, "Entreprise H4 (test)"], [B, "Entreprise B4 (test)"]]) await prisma.organization.upsert({ where: { id }, update: {}, create: { id, nom } });
  await prisma.user.upsert({ where: { id: UID }, update: {}, create: { id: UID, name: "Admin test H4", email: "admin-h4@exemple.test", passwordHash: "x" } });
  await historiqueValide(H);
  roseAvant = await catalogue(ORG_OPERATEUR_ID);
});

afterAll(async () => {
  await prisma.organization.deleteMany({ where: { id: { in: [H, B] } } });
  await prisma.user.deleteMany({ where: { id: UID } });
  await prisma.indicePrix.deleteMany({ where: { serie: SERIE_TEST } });
  await prisma.$disconnect();
});

let propositionId = "";

describe("H4 — analyse : postes et proposition, RIEN au catalogue", () => {
  it("regroupe les lignes validées en postes, relie les lignes, propose un estimateur à CONSTRUIRE et le valide", async () => {
    const avant = await catalogue(H);
    const r = await analyserHistorique(H, UID, { avecIa: false });
    propositionId = r.propositionId;
    expect(r).toMatchObject({ version: 1, mode: "CONSTRUIRE" });
    const d = prismaPourOrg(prisma, H);
    const postes = await d.posteHistorique.findMany({ where: { organizationId: H } });
    // Pavé (deux formulations → un poste), bordure, main-d'œuvre, pierre (ventes + factures).
    expect(postes.length).toBe(4);
    expect(await d.ligneHistorique.count({ where: { organizationId: H, posteId: null } })).toBe(0);
    const c = await propositionCourante(H);
    expect(c!.proposition.statut).toBe("A_REVISER");
    const cles = c!.valeurs.map((v) => v.cle);
    expect(cles).toEqual(expect.arrayContaining(["politique:EXTERIEUR:tauxHoraireVendu", "politique:EXTERIEUR:markupMateriaux"]));
    expect(c!.valeurs.some((v) => v.cibleType === "Assembly")).toBe(true);
    expect(c!.valeurs.some((v) => v.cibleType === "WorkTask" && v.origine === "RAPPORT")).toBe(true);
    const pierre = c!.valeurs.find((v) => v.cibleType === "Material")!;
    expect(pierre).toMatchObject({ origine: "FACTURE", nbSources: 2 });
    const validation = c!.proposition.validation as { n: number; ecartMoyenPct: number; dansObjectif: number };
    expect(validation.n).toBe(5);
    expect(validation.ecartMoyenPct).toBeLessThan(10);
    // Rien n'est entré au catalogue de l'estimateur.
    expect(await catalogue(H)).toEqual(avant);
  });
});

describe("H4 — isolation entre entreprises", () => {
  it("une autre entreprise ne voit ni proposition ni repère, et ne peut ni accepter ni refuser avec les identifiants de H", async () => {
    expect(await propositionCourante(B)).toBeNull();
    await expect(analyserHistorique(B, UID, { avecIa: false })).rejects.toBeInstanceOf(PropositionRefusee);
    await expect(accepterValeurs(B, UID, propositionId, "tout")).rejects.toMatchObject({ statut: 404 });
    const ids = (await propositionCourante(H))!.valeurs.map((v) => v.id);
    await expect(refuserValeurs(B, UID, propositionId, ids)).rejects.toMatchObject({ statut: 404 });
    const codes = (await prismaPourOrg(prisma, H).posteHistorique.findMany({ where: { organizationId: H }, select: { assemblyCode: true } })).map((p) => p.assemblyCode!).filter(Boolean);
    expect(await reperesEditeur(B, codes)).toEqual({});
    expect(await catalogue(B)).toMatchObject({ materiaux: 0, assemblages: 0, prix: 0, provenances: 0 });
  });
});

describe("H4 — acceptation : écrit dans l'estimateur de l'organisation seulement", () => {
  it("refuser une valeur : rien n'est écrit, la valeur reste refusée", async () => {
    const c = (await propositionCourante(H))!;
    const acompte = c.valeurs.find((v) => v.cle === "politique:EXTERIEUR:tauxHoraireVendu")!;
    expect(await refuserValeurs(H, UID, propositionId, [acompte.id])).toBe(1);
    expect((await catalogue(H)).materiaux).toBe(0);
  });

  it("un écart est un repère : il ne s'accepte pas", async () => {
    const c = (await propositionCourante(H))!;
    const ecart = c.valeurs.find((v) => v.cibleType === "Ecart");
    if (ecart) await expect(accepterValeurs(H, UID, propositionId, [ecart.id])).rejects.toBeInstanceOf(PropositionRefusee);
  });

  it("« accepter tout » : politique en nouvelle version, matériaux + prix, tâche, postes types, provenance ; B et Exemple inchangées", async () => {
    const bAvant = await catalogue(B);
    const b = await accepterValeurs(H, UID, propositionId, "tout");
    expect(b.acceptees).toBeGreaterThan(0);
    expect(b.assemblages).toBeGreaterThan(0);
    const apres = await catalogue(H);
    expect(apres.materiaux).toBeGreaterThan(0);
    expect(apres.assemblages).toBe(b.assemblages);
    expect(apres.lignes).toBeGreaterThan(0);
    expect(apres.actives).toBe(1); // une seule politique active (EXTERIEUR), créée datée d'aujourd'hui
    expect(apres.provenances).toBeGreaterThanOrEqual(b.acceptees);
    const d = prismaPourOrg(prisma, H);
    const pol = await d.pricingPolicy.findFirstOrThrow({ where: { organizationId: H, typeSoumission: "EXTERIEUR", actif: true } });
    expect(Number(pol.markupMateriaux)).toBeCloseTo(1.5, 1);
    expect(pol.tauxHoraireVendu).toBeNull(); // refusé plus haut
    const prixPierre = await d.vendorPrice.findFirstOrThrow({ where: { organizationId: H, source: "FACTURE" } });
    // 30 $ de mars et juin 2026, ramenés en dollars de novembre (indice par défaut : 4 %/an).
    expect(Number(prixPierre.prixUnitaire)).toBeGreaterThan(30);
    expect(Number(prixPierre.prixUnitaire)).toBeLessThan(31);
    expect(prixPierre.rangSource).toBe(1);
    const prov = await d.provenanceHistorique.findFirstOrThrow({ where: { organizationId: H, cibleType: "VendorPrice", cibleId: prixPierre.id } });
    expect((prov.sources as { documents: string[] }).documents.length).toBe(2);
    expect(await d.workTask.count({ where: { organizationId: H, tauxSource: "CALIBRE" } })).toBe(1);
    // Statuts : acceptées, l'écart et la valeur refusée restent ; la version est partiellement acceptée.
    const c = (await propositionCourante(H))!;
    expect(c.proposition.statut).toBe("ACCEPTEE_PARTIELLEMENT");
    // Les autres organisations ne bougent pas.
    expect(await catalogue(B)).toEqual(bAvant);
    expect(await catalogue(ORG_OPERATEUR_ID)).toEqual(roseAvant);
  });

  it("l'estimateur de H calcule avec ses nouveaux postes types ; le repère de l'éditeur s'affiche, le prix n'en dépend pas", async () => {
    const cat = await chargerCatalogue("EXTERIEUR", new Date(), H);
    const pave = Object.values(cat.assemblages).find((a) => /pav/i.test(a.nom))!;
    const r = estimer(cat, { options: [{ numero: 1, titre: "t", inclusDansForfait: false, lignes: [{ assemblyCode: pave.code, mesures: { quantite: 500 } }] }], facteurs: {}, maintenant: new Date().toISOString() });
    expect(r.options[0].bloquants).toEqual([]);
    // ≈ 14 $/pi² × 500 (markup accepté 1,5 ≈ celui qui a servi à déduire le coût).
    expect(r.options[0].prix.avantTaxes / 500).toBeGreaterThan(12.5);
    expect(r.options[0].prix.avantTaxes / 500).toBeLessThan(15.5);
    const rep = await reperesEditeur(H, [pave.code]);
    expect(rep[pave.code]).toMatchObject({ documents: 5 });
    expect(rep[pave.code].p25).toBeLessThanOrEqual(rep[pave.code].p75);
  });
});

describe("H4 — ré-analyse et indice des prix", () => {
  it("nouvelle version en mode ADAPTER ; l'ancienne est remplacée et ne s'accepte plus", async () => {
    const r = await analyserHistorique(H, UID, { avecIa: false });
    expect(r).toMatchObject({ version: 2, mode: "ADAPTER" });
    const ancienne = await prismaPourOrg(prisma, H).propositionEstimateur.findUniqueOrThrow({ where: { id: propositionId } });
    expect(ancienne.statut).toBe("REMPLACEE");
    await expect(accepterValeurs(H, UID, propositionId, "tout")).rejects.toMatchObject({ statut: 409 });
    // Les postes types acceptés sont reconnus : pas reproposés à l'identique.
    const c = (await propositionCourante(H))!;
    expect(c.valeurs.filter((v) => v.cibleType === "Assembly" && v.statut === "PROPOSEE" && v.cibleId === null)).toEqual([]);
  });

  it("indice de plateforme (aucune organisation) : saisie et lecture par série", async () => {
    await enregistrerIndice("2025-01", 100, "test", SERIE_TEST);
    await enregistrerIndice("2026-01", 104.5, "test", SERIE_TEST);
    await enregistrerIndice("2026-01", 104, "test (corrigé)", SERIE_TEST);
    expect(await indicesPrix(SERIE_TEST)).toEqual([{ mois: "2025-01", valeur: 100 }, { mois: "2026-01", valeur: 104 }]);
    await expect(enregistrerIndice("2026-13x", 1, null, SERIE_TEST)).rejects.toBeInstanceOf(PropositionRefusee);
  });
});
