/**
 * Module 13 §7 (T13.7–T13.9) — image de marque par organisation, sur base JETABLE (scripts/tests-integration.sh) ;
 * les deux modes (propriétaire et RLS_APP=1). Deux organisations : Exemple (opératrice, org_principale) et B.
 *  - la migration a inséré la marque ACTUELLE de Exemple (BRANDKIT_OPERATEUR) → palettes et rendu d'avant ;
 *  - B enregistre sa marque sans toucher celle de Exemple ; aucune lecture sans organisation (garde + RLS) ;
 *  - fichiers de la marque rangés sous « <B>/marque/… », servis par /api/marque/<B>/… seulement ;
 *  - thème injecté pour B seulement ; en-tête des PDF simples à son nom.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

vi.mock("@/auth", () => ({ auth: async () => null, authBrut: async () => null }));

import { prisma } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg } from "@/lib/organisation/contexte";
import { getIdentite, viderCacheIdentite } from "@/lib/organisation/parametres";
import { PALETTE } from "@/lib/soumission-identite";
import { BRANDKIT_OPERATEUR, paletteSoumission } from "./marque";
import { enregistrerValeursMarque, lireBrandKit, majBrandKit, schemaValeursMarque } from "./brandkit";
import { enregistrerFichierMarque, entreprisePdf, lireFichierMarque, logosPdf, themeDeLOrganisation } from "./serveur";
import { GET } from "@/app/api/marque/[org]/[fichier]/route";

const A = "org_principale";
const B = "org_test_marque_b";
let dossier: string;
const ancien = process.env.UPLOAD_DIR;
// PNG 1 × 1 bleu.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkqPr/HwAE7AJxD1RnsgAAAABJRU5ErkJggg==", "base64");

const valeurs = (o: Record<string, string> = {}) =>
  schemaValeursMarque.parse({
    couleurPrimaire: "#225588", couleurSecondaire: "#163a5f", couleurAccent: "", couleurTexteSurPrimaire: "auto",
    policeTitres: "Inter", policeTexte: "", rayonBordure: "0.5rem", tonCommunication: "Direct et sobre.", signatureCourriel: "Toto", ...o,
  });

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  dossier = await mkdtemp(path.join(tmpdir(), "marque-"));
  process.env.UPLOAD_DIR = dossier;
  await prisma.organization.upsert({ where: { id: B }, update: {}, create: { id: B, nom: "Toitures Test" } });
  await prismaPourOrg(prisma, B).organizationSettings.upsert({
    where: { organizationId: B }, update: {},
    create: { organizationId: B, raisonSociale: "1111-2222 Québec inc.", nomCommercial: "Toitures Test", telephone: "581-555-0101" },
  });
  viderCacheIdentite();
});

afterAll(async () => {
  process.env.UPLOAD_DIR = ancien;
  await rm(dossier, { recursive: true, force: true });
  await prisma.organization.deleteMany({ where: { id: B } });
  await prisma.$disconnect();
});

describe("Exemple : marque d'origine insérée par la migration", () => {
  it("BrandKit de Exemple = BRANDKIT_OPERATEUR ; palettes identiques à avant ; aucun thème injecté", async () => {
    const k = await lireBrandKit(A);
    expect(k).toEqual(expect.objectContaining({
      couleurPrimaire: BRANDKIT_OPERATEUR.couleurPrimaire, couleurSecondaire: BRANDKIT_OPERATEUR.couleurSecondaire,
      couleurAccent: BRANDKIT_OPERATEUR.couleurAccent, couleurTexteSurPrimaire: "#ffffff", policeTitres: "Montserrat", policeTexte: "Outfit",
      rayonBordure: "0.75rem", tonCommunication: null, signatureCourriel: "Exemple", logoDocumentId: null, nuances: BRANDKIT_OPERATEUR.nuances,
    }));
    const id = await getIdentite(A);
    expect(id.marque.operatrice).toBe(true);
    expect(id.marque.logosIntegres).toBe(true);
    expect(paletteSoumission(id.marque)).toEqual(PALETTE);
    expect(await themeDeLOrganisation(A)).toEqual({ css: null, googleFonts: null });
    // Exemple aussi : son nom (jamais la plateforme), son logo d'origine ; facture sans téléphone ni RBQ.
    const fa = await entreprisePdf(A);
    expect(fa.nom).toBe(id.nom);
    expect(fa.logo).toMatch(/logo-couleur\.png$/);
    expect(fa.coordonnees.join(" ")).not.toMatch(/RBQ|418/);
    expect((await entreprisePdf(A, "soumission")).coordonnees.join(" ")).toContain("RBQ");
    expect((await logosPdf(id.marque)).bandeau).toMatch(/logo-blanc\.png$/);
  });
});

describe("organisation B", () => {
  it("enregistre sa marque sans toucher celle de Exemple ; texte sur primaire calculé ; identité à jour", async () => {
    const avantOperatrice = await lireBrandKit(A);
    const r = await enregistrerValeursMarque(B, valeurs());
    expect(r.ok).toBe(true);
    expect(await lireBrandKit(A)).toEqual(avantOperatrice);
    const kB = await lireBrandKit(B);
    expect(kB).toEqual(expect.objectContaining({ organizationId: B, couleurPrimaire: "#225588", couleurTexteSurPrimaire: "#ffffff", policeTitres: "Inter" }));
    expect(kB!.valideLe).toBeInstanceOf(Date);
    const id = await getIdentite(B);
    expect(id.signature).toBe("Toto");
    expect(id.marque.primaire).toBe("#225588");
    expect(id.marque.operatrice).toBe(false);
    // Jaune pâle : texte noir calculé (R20).
    await enregistrerValeursMarque(B, valeurs({ couleurPrimaire: "#fff3b0" }));
    expect((await lireBrandKit(B))!.couleurTexteSurPrimaire).toBe("#000000");
    await enregistrerValeursMarque(B, valeurs());
  });

  it("isolation : chaque organisation ne voit que sa ligne ; aucune lecture sans organisation", async () => {
    expect((await prismaPourOrg(prisma, B).brandKit.findMany()).map((k) => k.organizationId)).toEqual([B]);
    expect((await prismaPourOrg(prisma, A).brandKit.findMany()).map((k) => k.organizationId)).toEqual([A]);
    await expect(prisma.brandKit.findMany()).rejects.toThrow();
    // B ne peut pas viser la ligne de Exemple par son id.
    const orgOp = await lireBrandKit(A);
    expect(await prismaPourOrg(prisma, B).brandKit.findFirst({ where: { id: orgOp!.id } })).toBeNull();
    await prismaPourOrg(prisma, B).brandKit.updateMany({ where: { id: orgOp!.id }, data: { couleurPrimaire: "#000000" } });
    expect((await lireBrandKit(A))!.couleurPrimaire).toBe("#d04c6c");
  });

  it("police « fichier » d'une autre organisation refusée", async () => {
    const docOperatrice = await enregistrerFichierMarque({ org: A, userId: null, nom: "marque-test police", type: "font/woff2", contenu: Buffer.from("wOF2xxxx"), extension: ".woff2" });
    const r = await enregistrerValeursMarque(B, valeurs({ policeTexte: `fichier:${docOperatrice}` }));
    expect(r).toEqual({ ok: false, error: "Fichier de police introuvable." });
    await prismaPourOrg(prisma, A).document.deleteMany({ where: { id: docOperatrice } });
  });

  it("logo : rangé sous « <B>/marque/ », servi pour B seulement, logos du PDF lus", async () => {
    const doc = await enregistrerFichierMarque({ org: B, userId: null, nom: "Logo — test.png", type: "image/png", contenu: PNG, extension: ".png" });
    const d = await prismaPourOrg(prisma, B).document.findFirstOrThrow({ where: { id: doc } });
    expect(d.cheminFichier.startsWith(`${B}/marque/`)).toBe(true);
    await majBrandKit(B, { logoDocumentId: doc, logoSombreDocumentId: doc });
    const f = await lireFichierMarque(B, "logo");
    expect(f?.contenu.equals(PNG)).toBe(true);
    expect(f?.type).toBe("image/png");
    const rep = await GET(new Request(`http://local/api/marque/${B}/logo`), { params: { org: B, fichier: "logo" } });
    expect(rep.status).toBe(200);
    expect(Buffer.from(await rep.arrayBuffer()).equals(PNG)).toBe(true);
    // Exemple n'a aucun logo déposé ; fichiers inconnus et organisations invalides : 404.
    expect((await GET(new Request("http://local/"), { params: { org: A, fichier: "logo" } })).status).toBe(404);
    expect((await GET(new Request("http://local/"), { params: { org: B, fichier: "guide" } })).status).toBe(404);
    expect((await GET(new Request("http://local/"), { params: { org: "../x", fichier: "logo" } })).status).toBe(404);
    const logos = await logosPdf((await getIdentite(B)).marque);
    expect(Buffer.isBuffer(logos.entete) && (logos.entete as Buffer).equals(PNG)).toBe(true);
  });

  it("thème injecté et en-tête des PDF simples à son nom", async () => {
    const t = await themeDeLOrganisation(B);
    expect(t?.css).toContain("--primary:210 60% 33.3%");
    expect(t?.googleFonts).toContain("family=Inter");
    expect(await entreprisePdf(B)).toMatchObject({ nom: "Toitures Test", accent: "#225588", pied: null, specimen: null });
    expect((await entreprisePdf(B)).coordonnees.join(" ")).not.toContain("581-555-0101"); // facture : pas de téléphone
    expect((await entreprisePdf(B, "soumission")).coordonnees).toContain("581-555-0101");
    // Dans le contexte de B (page publique, job) : la même chose sans argument.
    expect((await avecOrganisation(B, () => getIdentite())).nom).toBe("Toitures Test");
  });
});
