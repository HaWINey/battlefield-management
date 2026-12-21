import { afterAll, beforeAll, describe, expect, it as itVitest, vi } from "vitest";

/** Photos avant / après de la demande d'avis, sur base JETABLE : choix, page publique, refus. */
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: vi.fn(async () => undefined), texterAdminSeulement: vi.fn(async () => undefined), lienCrm: (c: string) => `https://crm.test${c}`, estContactInterne: () => false }));

import { prisma } from "@/lib/prisma";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { signProjectToken, signQuoteToken } from "@/lib/public-link";
import { choisirPhotoAvis, ouvrirAvisPublic, photoAvisPublique, photosPourAvis, publicAvisUrl } from "./avis";
import { creerOrganisationTest, type OrgTest } from "./fabrique-int-test";

const ORG = "org_test_avis_photos";
const it = (nom: string, fn: () => Promise<unknown>) => itVitest(nom, () => avecOrganisation(ORG, fn).then(() => undefined));
let t: OrgTest;
let p1: string, p2: string, d1: string, d2: string, dAutre: string, pdf: string;

beforeAll(async () => {
  process.env.AUTH_SECRET ||= "secret-de-test-pour-les-jetons";
  t = await creerOrganisationTest(ORG, "Avis test");
  const client = await t.db.client.create({ data: { organizationId: ORG, name: "Robert Essai" } });
  p1 = (await t.db.project.create({ data: { organizationId: ORG, name: "Manteau de foyer", clientId: client.id, status: "TERMINE" } })).id;
  p2 = (await t.db.project.create({ data: { organizationId: ORG, name: "Autre projet", clientId: client.id, status: "TERMINE" } })).id;
  const doc = (projectId: string, nom: string, type = "image/jpeg") => t.db.document.create({ data: { organizationId: ORG, nom, cheminFichier: `${nom}.jpg`, type, projectId } }).then((d) => d.id);
  d1 = await doc(p1, "avant-salon"); d2 = await doc(p1, "apres-salon"); dAutre = await doc(p2, "autre"); pdf = await doc(p1, "plan", "application/pdf");
}, 60_000);
afterAll(async () => { await prisma.$disconnect(); });

describe("photos avant / après pour l'avis", () => {
  it("choisir, changer et retirer ; seules les images d'un projet", async () => {
    expect(await choisirPhotoAvis(d1, "AVANT")).toMatchObject({ ok: true, projectId: p1 });
    expect(await choisirPhotoAvis(d2, "APRES")).toMatchObject({ ok: true });
    expect(await choisirPhotoAvis(pdf, "APRES")).toMatchObject({ ok: false });
    expect((await photosPourAvis(p1)).map((x) => `${x.nom}:${x.moment}`).sort()).toEqual(["apres-salon:APRES", "avant-salon:AVANT"]);
  });

  it("page publique : jeton du projet exigé, photos classées avant / après, prénom, aucun autre projet", async () => {
    const sig = signProjectToken(p1);
    const d = (await ouvrirAvisPublic(p1, sig))!;
    expect(d).toMatchObject({ prenom: "Robert", nomProjet: "Manteau de foyer", avant: [d1], apres: [d2] });
    expect(publicAvisUrl(p1)).toMatch(new RegExp(`/suivi/${p1}/${sig}/avis$`));
    expect(await ouvrirAvisPublic(p1, signProjectToken(p2))).toBeNull();
    expect(await ouvrirAvisPublic(p1, signQuoteToken(p1))).toBeNull();
    expect(await ouvrirAvisPublic(p1, "")).toBeNull();
  });

  it("photo publique : seulement une photo CHOISIE de CE projet avec SON jeton", async () => {
    const sig = signProjectToken(p1);
    expect(await photoAvisPublique(p1, sig, d1)).toMatchObject({ id: d1, photoAvis: "AVANT" });
    expect(await photoAvisPublique(p1, sig, dAutre)).toBeNull(); // photo d'un autre projet
    expect(await photoAvisPublique(p2, signProjectToken(p2), d1)).toBeNull(); // bon jeton, mauvais projet
    expect(await photoAvisPublique(p1, signProjectToken(p2), d1)).toBeNull(); // jeton d'un autre projet
    await choisirPhotoAvis(d1, null);
    expect(await photoAvisPublique(p1, sig, d1)).toBeNull(); // retirée : plus servie
  });
});
