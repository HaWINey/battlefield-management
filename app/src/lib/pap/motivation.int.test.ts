import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, phase 7, T3.7) — intégration de la motivation et de la carte QR sur base
 * JETABLE (scripts/tests-integration.sh) : organisation du slug, carte d'un vendeur actif / désactivé, lead né de la
 * carte (attribution, consentement, porte signée, doublon), objectifs et compétitions, tableaux, victoires, isolation.
 */
const orgActive = vi.hoisted(() => ({ id: "org_principale" }));
vi.mock("@/lib/organisation/contexte", async (orig) => ({ ...(await orig<typeof import("@/lib/organisation/contexte")>()), getOrgId: async () => orgActive.id }));
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: async () => undefined, texterAdminSeulement: async () => undefined, lienCrm: (c: string) => `https://crm.test${c}`, estContactInterne: () => false, alerterBug: async () => undefined, notifyAdmin: async () => undefined }));

import { prisma } from "@/lib/prisma";
import { prismaPourOrg } from "@/lib/organisation/contexte";
import { orgDeLigne } from "@/lib/organisation/ligne";
import { assurerStatuts } from "./statuts";
import { enregistrerCognage } from "./cognage";
import { jourQuebec } from "./motivation";
import {
  carteDuSlug, competitions, creerLeadCarte, enregistrerCompetition, enregistrerObjectif, maProgression, photosChantiers, soumissionsSansCommission,
  tableauMotivation, tableauTv, victoires,
} from "./motivation-donnees";

const A = "org_principale";
const B = "org_test_motiv";
let vendeur = "";
let porteId = "";

beforeAll(async () => {
  await prisma.organization.create({ data: { id: B, nom: "Entreprise de test motivation" } });
  const u = await prisma.user.create({ data: { name: "Jo Carte", email: "jo-carte@test.local", passwordHash: "x", role: "VENDEUR_PAP" } });
  vendeur = u.id;
  await prisma.membership.create({ data: { userId: vendeur, organizationId: A, role: "VENDEUR_PAP" } });
  await prismaPourOrg(prisma, A).vendeurPap.create({ data: { organizationId: A, userId: vendeur, slug: "jo-carte" } });
  await prisma.reglementMunicipal.createMany({
    data: [{ codeMunicipalite: "99101", ville: "Ville motivation", etat: "CONFIRME", permisRequis: false, jours: [0, 1, 2, 3, 4, 5, 6], heureDebut: "00:00", heureFin: "23:59" }],
    skipDuplicates: true,
  });
  await prisma.adresseRef.createMany({ data: [{ id: "rqa-m1", numero: "77", rue: "rue des Pins", ville: "Ville motivation", codeMunicipalite: "99101", lat: 46.8, lng: -71.2, idBatiment: "bm1", categorie: "RESI" }], skipDuplicates: true });
  await assurerStatuts(A);
  await assurerStatuts(B);
  const r = await enregistrerCognage(A, { id: vendeur }, { idClient: "00000000-0000-4000-8000-00000000a001", adresseRefId: "rqa-m1", statutCode: "PAS_LA", faitLe: new Date().toISOString(), lat: 46.8, lng: -71.2, precisionM: 5 });
  if (!r.ok) throw new Error(r.raison);
  porteId = r.porteId;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("carte d'affaires QR", () => {
  it("le slug donne l'organisation ; vendeur désactivé = entreprise seule", async () => {
    expect(await orgDeLigne("VendeurPap", "slug", "jo-carte")).toBe(A);
    expect(await orgDeLigne("VendeurPap", "slug", "inconnu")).toBeNull();
    expect((await carteDuSlug(A, "jo-carte"))?.vendeur?.prenom).toBe("Jo");
    expect(await carteDuSlug(B, "jo-carte")).toBeNull();
    await prisma.membership.updateMany({ where: { userId: vendeur, organizationId: A }, data: { actif: false } });
    expect((await carteDuSlug(A, "jo-carte"))?.vendeur).toBeNull();
    await prisma.membership.updateMany({ where: { userId: vendeur, organizationId: A }, data: { actif: true } });
    expect(await photosChantiers(A)).toEqual([]);
  });

  it("lead né de la carte : PORTE_A_PORTE, attribué, consentement, porte rattachée ; 2e demande = rattachée", async () => {
    const d = { nom: "Marie Roy", telephone: "+14185550142", courriel: "marie@test.local", typeCode: "TERRASSEMENT", message: "Pavé" };
    const r = await creerLeadCarte(A, vendeur, d, porteId);
    expect(r).toMatchObject({ ok: true, nouveau: true });
    if (!r.ok) return;
    const lead = await prismaPourOrg(prisma, A).lead.findFirst({ where: { id: r.leadId } });
    expect(lead).toMatchObject({ source: "PORTE_A_PORTE", vendeurPapId: vendeur, engagementStatus: "HANDOFF", consentSource: "PORTE_A_PORTE:carte-qr", phone: "+14185550142", address: "77 rue des Pins" });
    expect((await prismaPourOrg(prisma, A).porte.findFirst({ where: { id: porteId } }))?.leadId).toBe(r.leadId);
    expect(await prismaPourOrg(prisma, A).todo.count({ where: { leadId: r.leadId } })).toBe(1);
    const r2 = await creerLeadCarte(A, vendeur, { ...d, courriel: null }, null);
    expect(r2).toMatchObject({ ok: true, nouveau: false, leadId: r.leadId });
    expect(await prismaPourOrg(prisma, B).lead.count()).toBe(0);

    await prismaPourOrg(prisma, A).appointment.create({ data: { organizationId: A, leadId: r.leadId, dateHeure: new Date(Date.now() + 2 * 86_400_000) } });
    const v = await victoires(A);
    expect(v.map((x) => [x.type, x.vendeurId])).toContainEqual(["RDV", vendeur]);
    expect(await victoires(B)).toEqual([]);
  });

  it("objectifs, compétitions et tableaux", async () => {
    const aujourdhui = jourQuebec(new Date());
    expect((await enregistrerObjectif(A, null, { vendeurId: vendeur, mesure: "PORTES", periode: "JOUR", cible: 2 })).ok).toBe(true);
    expect((await enregistrerObjectif(A, null, { vendeurId: "inconnu", mesure: "PORTES", periode: "JOUR", cible: 2 })).ok).toBe(false);
    expect((await enregistrerCompetition(A, null, { nom: "Défi", mesure: "PORTES", debut: aujourdhui, fin: aujourdhui, prix: "Souper" })).ok).toBe(true);

    const p = await maProgression(A, vendeur);
    expect(p.objectifs[0].progression).toMatchObject({ valeur: 1, cible: 2, pourcentage: 50, atteint: false });
    expect(p.rangs.find((x) => x.periode === "JOUR" && x.mesure === "PORTES")?.rang).toBe(1);

    const t = await tableauMotivation(A);
    const jour = t.periodes.find((x) => x.periode === "JOUR")!;
    expect(jour.classements.PORTES[0]).toMatchObject({ vendeurId: vendeur, valeur: 1, rang: 1 });
    expect(t.competitions[0]).toMatchObject({ nom: "Défi", etat: "EN_COURS" });
    expect(t.competitions[0].classement[0]).toMatchObject({ vendeurId: vendeur, valeur: 1 });
    expect(t.badges.find((b) => b.vendeurId === vendeur)?.obtenus.map((b) => b.code)).toContain("PREMIERE_PORTE");

    const tv = await tableauTv(A);
    expect(tv.competitions).toHaveLength(1);
    expect(tv.semaine.classements.RDV.length).toBeGreaterThan(0);

    const tb = await tableauMotivation(B);
    expect(tb.vendeurs).toEqual([]);
    expect(tb.objectifs).toEqual([]);
    expect(await competitions(B, [])).toEqual([]);
    expect(await soumissionsSansCommission(A)).toEqual([]);
  });
});
