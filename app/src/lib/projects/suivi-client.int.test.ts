import { afterAll, beforeAll, describe, expect, it as itVitest, vi } from "vitest";

/**
 * Lot 7.1 — page de suivi du client sur base JETABLE : modèle de sécurité de la page publique et de sa route de photos.
 * Prouve : jeton d'un autre projet refusé, jeton de SOUMISSION refusé, photo non « visible au client » refusée, photo
 * d'un autre projet (même entreprise ou autre entreprise) refusée, aucune donnée interne dans ce que le client reçoit.
 * Et lot 7.3 : la tâche « Demander un avis » n'est créée qu'une fois par projet.
 */
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: vi.fn(async () => undefined), texterAdminSeulement: vi.fn(async () => undefined), lienCrm: (c: string) => `https://crm.test${c}`, estContactInterne: () => false }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { signProjectToken, signQuoteToken } from "@/lib/public-link";
import { changerPhotoVisible, lireSuiviClient, ouvrirSuiviPublic, photoSuiviPublique } from "./suivi-client";
import { REF_TACHE_AVIS, tacheDemandeAvis } from "./avis";
import { FOURNISSEUR_SECRET, creerOrganisationTest, creerSoumission, optionPave, resultat, type OrgTest } from "./fabrique-int-test";

const ORG = "org_test_suivi_client";
const AUTRE = "org_test_suivi_autre";
const it = (nom: string, fn: () => Promise<unknown>) => itVitest(nom, () => avecOrganisation(ORG, fn).then(() => undefined));
let t: OrgTest;
let autre: OrgTest;
let n = 0;

async function projet(o: OrgTest = t) {
  const client = await o.db.client.create({ data: { organizationId: o.orgId, name: `Julie Suivi${++n}`, email: `julie${n}@client.test` } });
  const p = await o.db.project.create({
    data: { organizationId: o.orgId, name: `Pavé avant ${n}`, clientId: client.id, status: "PLANIFIE", budget: new Prisma.Decimal(2714.25), responsableId: o.userId, dateDebut: new Date("2026-12-07T00:00:00Z"), dateFin: new Date("2026-12-09T00:00:00Z"), heureArrivee: "07:30" },
  });
  const q = await creerSoumission(o, resultat([optionPave(1, o.vendorId)]), { projectId: p.id, clientId: client.id });
  await o.db.projectStart.create({ data: { organizationId: o.orgId, projectId: p.id, quoteId: q.quoteId, optionsRetenues: [1], dateDebutStatut: "A_CONFIRMER", acompteMontant: new Prisma.Decimal(1149.75), dateSignature: new Date("2026-11-30T00:00:00Z") } });
  await o.db.scheduleTask.create({ data: { organizationId: o.orgId, projectId: p.id, nom: "Excavation interne (option 1)", libelleClient: "Excavation", dateDebut: new Date("2026-12-07T00:00:00Z"), dateFin: new Date("2026-12-07T00:00:00Z"), dureeJours: 1, visibleClient: true, heuresPrevues: new Prisma.Decimal(37.5) } as never });
  await o.db.shoppingItem.create({ data: { organizationId: o.orgId, projectId: p.id, origine: "MANUEL", description: "Pierre 0-3/4", quantite: new Prisma.Decimal(15.5), unite: "tonne", montantEstime: new Prisma.Decimal(359.14), vendorId: o.vendorId, modeApprovisionnement: "LIVRAISON", statut: "A_ACHETER" } });
  return { id: p.id, quoteId: q.quoteId, numero: q.numero };
}
const photo = (projectId: string, visibleClient: boolean, o: OrgTest = t, type = "image/jpeg") =>
  o.db.document.create({ data: { organizationId: o.orgId, projectId, nom: `photo-${++n}.jpg`, cheminFichier: `uploads/test/photo-${n}.jpg`, type, visibleClient } });

beforeAll(async () => {
  process.env.AUTH_SECRET = "secret-int-suivi";
  t = await creerOrganisationTest(ORG, "Suivi test");
  autre = await creerOrganisationTest(AUTRE, "Autre entreprise");
}, 60_000);
afterAll(async () => { await prisma.$disconnect(); });

describe("page publique : jeton", () => {
  it("le bon jeton ouvre le suivi du projet", async () => {
    const p = await projet();
    const d = await ouvrirSuiviPublic(p.id, signProjectToken(p.id), new Date("2026-11-30T15:00:00Z"));
    expect(d).not.toBeNull();
    expect(d!.etape.titre).toBe("En attente de votre dépôt");
    expect(d!.dates).toEqual({ debut: "2026-12-07", fin: "2026-12-09", debutAConfirmer: true, heureArrivee: "07:30" });
    expect(d!.depot).toEqual({ montant: 1149.75, recu: false, recuLe: null });
    expect(d!.deroulement.map((e) => e.libelle)).toEqual(["Excavation"]);
    expect(d!.jalons.map((j) => j.cle)).not.toContain("materiel");
    expect(d!.jalons.map((j) => j.cle)).not.toContain("facture");
    expect(d!.soumission?.numero).toBe(p.numero);
  });

  it("jeton d'un AUTRE projet refusé ; jeton de SOUMISSION refusé ; projet inconnu = même refus", async () => {
    const a = await projet();
    const b = await projet();
    expect(await ouvrirSuiviPublic(a.id, signProjectToken(b.id))).toBeNull();
    expect(await ouvrirSuiviPublic(a.id, signQuoteToken(a.id))).toBeNull();
    expect(await ouvrirSuiviPublic(a.id, signQuoteToken(a.quoteId))).toBeNull();
    expect(await ouvrirSuiviPublic("projet-inconnu", signProjectToken("projet-inconnu"))).toBeNull();
    expect(await ouvrirSuiviPublic(a.id, "")).toBeNull();
  });

  it("ce que le client reçoit : jamais de coût, d'heures, de fournisseur, de sous-traitant ni d'identifiant de tâche", async () => {
    const p = await projet();
    const brut = JSON.stringify(await ouvrirSuiviPublic(p.id, signProjectToken(p.id)));
    for (const interdit of [FOURNISSEUR_SECRET, "Arpenteur Secret", "2714", "37.5", "359.14", "Pierre 0-3/4", "interne", "heuresPrevues", "budget"]) expect(brut, interdit).not.toContain(interdit);
    const tache = await t.db.scheduleTask.findFirstOrThrow({ where: { projectId: p.id } });
    expect(brut).not.toContain(tache.id);
  });
});

describe("photos de la page publique", () => {
  it("photo visible de CE projet : servie ; non visible : refusée ; décochée : refusée tout de suite", async () => {
    const p = await projet();
    const sig = signProjectToken(p.id);
    const oui = await photo(p.id, true);
    const non = await photo(p.id, false);
    expect((await photoSuiviPublique(p.id, sig, oui.id))?.id).toBe(oui.id);
    expect(await photoSuiviPublique(p.id, sig, non.id)).toBeNull();
    expect((await lireSuiviClient(p.id))!.photos.map((x) => x.id)).toEqual([oui.id]);
    await changerPhotoVisible(oui.id, false);
    expect(await photoSuiviPublique(p.id, sig, oui.id)).toBeNull();
  });

  it("photo d'un AUTRE projet refusée (même avec son propre jeton sous l'adresse de ce projet)", async () => {
    const a = await projet();
    const b = await projet();
    const deB = await photo(b.id, true);
    expect(await photoSuiviPublique(a.id, signProjectToken(a.id), deB.id)).toBeNull();
    expect(await photoSuiviPublique(a.id, signProjectToken(b.id), deB.id)).toBeNull();
    expect((await photoSuiviPublique(b.id, signProjectToken(b.id), deB.id))?.id).toBe(deB.id);
  });

  it("photo d'un projet d'une AUTRE entreprise refusée ; jeton de soumission refusé ; document qui n'est pas une image refusé", async () => {
    const a = await projet();
    const x = await avecOrganisation(AUTRE, async () => {
      const p = await projet(autre);
      return { p, d: await photo(p.id, true, autre) };
    });
    expect(await photoSuiviPublique(a.id, signProjectToken(a.id), x.d.id)).toBeNull();
    const oui = await photo(a.id, true);
    expect(await photoSuiviPublique(a.id, signQuoteToken(a.id), oui.id)).toBeNull();
    const pdf = await photo(a.id, true, t, "application/pdf");
    expect(await photoSuiviPublique(a.id, signProjectToken(a.id), pdf.id)).toBeNull();
    expect(await changerPhotoVisible(pdf.id, true)).toMatchObject({ ok: false });
  });
});

describe("demande d'avis au paiement (lot 7.3)", () => {
  it("une seule tâche par projet, au responsable, rien d'envoyé", async () => {
    const p = await projet();
    const a = await tacheDemandeAvis(p.id, null);
    const b = await tacheDemandeAvis(p.id, null);
    expect(a).toMatchObject({ creee: true });
    expect(b).toEqual({ id: a!.id, creee: false });
    const todos = await t.db.todo.findMany({ where: { projectId: p.id, sourceRef: REF_TACHE_AVIS } });
    expect(todos).toHaveLength(1);
    expect(todos[0]).toMatchObject({ titre: expect.stringMatching(/^Demander un avis à Julie Suivi/), assignedToId: t.userId, statut: "A_FAIRE" });
  });
});
