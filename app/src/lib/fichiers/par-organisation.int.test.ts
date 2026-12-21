/**
 * Étape 7 R7 (module 13) — fichiers rangés et protégés par organisation. Base JETABLE (scripts/tests-integration.sh),
 * pilote de stockage local dans un dossier temporaire. Deux organisations : Exemple (opératrice, org_principale) et B.
 *   - une nouvelle clé de B commence par « <B>/ » ; celle de Exemple n'a AUCUN préfixe (chemins inchangés) ;
 *   - /api/files-raw : le fichier de B n'est servi qu'à B (même si une ligne de Exemple référençait sa clé) ;
 *   - partage public (sans session) : servi dans l'organisation de la ligne ;
 *   - une organisation ne peut ni lire ni écrire dans l'espace d'une autre.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";

vi.mock("@/auth", () => ({ auth: async () => ({ user: { id: "utilisateur-test-r7", role: "ADMIN" } }), authBrut: async () => null }));

import { prisma } from "@/lib/prisma";
import { avecOrganisation, prismaPourOrg } from "@/lib/organisation/contexte";
import { AccesCleRefuse, nouvelleCle, stockage } from "@/lib/storage";
import { accesFichierPermis, organisationsDuFichier } from "@/lib/fichiers/appartenance";
import { GET as filesRaw } from "@/app/api/files-raw/[...filename]/route";
import { GET as partage } from "@/app/api/public/partage/[jeton]/[docId]/route";

const A = "org_principale";
const B = "org_test_fichiers_r7";
let dossier: string;
const ancien = process.env.UPLOAD_DIR;

beforeAll(async () => {
  if (!/test/.test(process.env.DATABASE_URL ?? "")) throw new Error("Base de test seulement (DATABASE_URL sans « test »).");
  dossier = await mkdtemp(path.join(tmpdir(), "r7-fichiers-"));
  process.env.UPLOAD_DIR = dossier;
  await prisma.organization.upsert({ where: { id: B }, update: {}, create: { id: B, nom: "Entreprise de test des fichiers" } });
});

afterAll(async () => {
  process.env.UPLOAD_DIR = ancien;
  await rm(dossier, { recursive: true, force: true });
  await prismaPourOrg(prisma, A).document.deleteMany({ where: { nom: { startsWith: "r7-" } } });
  await prisma.organization.deleteMany({ where: { id: B } });
  await prisma.$disconnect();
});

/** Téléverse comme le font les écrivains du CRM : clé de l'organisation active + ligne Document. */
async function televerser(org: string, nom: string, contenu: string) {
  return avecOrganisation(org, async () => {
    const cle = await nouvelleCle(`${randomBytes(8).toString("hex")}.png`);
    await stockage().put(cle, Buffer.from(contenu), "image/png");
    const doc = await prismaPourOrg(prisma, org).document.create({
      data: { organizationId: org, nom, cheminFichier: cle, type: "image/png", taille: contenu.length },
    });
    return { cle, doc };
  });
}

const lireRaw = (org: string, cle: string, encoder = false) =>
  avecOrganisation(org, () =>
    filesRaw(new Request(`http://local/api/files-raw/${cle}`), { params: { filename: encoder ? [encodeURIComponent(cle)] : cle.split("/") } }),
  );

describe("R7 — fichiers par organisation (base jetable, stockage local)", () => {
  it("Exemple garde ses chemins (aucun préfixe) ; B est rangée sous « <B>/ »", async () => {
    const orgOp = await televerser(A, "r7-rose.png", "contenu-rose");
    const b = await televerser(B, "r7-b.png", "contenu-b");
    expect(orgOp.cle).not.toContain("/");
    expect(b.cle.startsWith(`${B}/`)).toBe(true);
    expect(b.doc.cheminFichier).toBe(b.cle);
    expect((await readdir(dossier)).sort()).toEqual([B, orgOp.cle].sort());
    expect(await readdir(path.join(dossier, B))).toEqual([b.cle.slice(B.length + 1)]);
  });

  it("/api/files-raw : le fichier de B n'est servi qu'à B ; celui de Exemple qu'à Exemple", async () => {
    const orgOp = await televerser(A, "r7-rose2.png", "rose-2");
    const b = await televerser(B, "r7-b2.png", "b-2");

    const pourB = await lireRaw(B, b.cle);
    expect(pourB.status).toBe(200);
    expect(await pourB.text()).toBe("b-2");
    expect((await lireRaw(B, b.cle, true)).status).toBe(200); // nom encodé (« %2F ») accepté aussi

    expect((await lireRaw(A, b.cle)).status).toBe(404); // Exemple ne voit pas le fichier de B
    expect((await lireRaw(A, b.cle, true)).status).toBe(404);
    expect((await lireRaw(B, orgOp.cle)).status).toBe(404); // B ne voit pas celui de Exemple

    const pourOperatrice = await lireRaw(A, orgOp.cle);
    expect(pourOperatrice.status).toBe(200);
    expect(await pourOperatrice.text()).toBe("rose-2");
  });

  it("préfixe d'une autre organisation refusé même si une ligne de l'organisation active référence la clé", async () => {
    const b = await televerser(B, "r7-b3.png", "b-3");
    // Ligne de Exemple qui pointe (à tort) vers la clé de B : le contrôle « ligne de l'organisation » passerait…
    await prismaPourOrg(prisma, A).document.create({ data: { organizationId: A, nom: "r7-faux-lien.png", cheminFichier: b.cle, type: "image/png", taille: 1 } });
    expect(accesFichierPermis(await organisationsDuFichier(b.cle), A)).toBe(true);
    // … mais la clé est dans l'espace de B : refus, et le stockage lui-même refuse aussi.
    expect((await lireRaw(A, b.cle)).status).toBe(404);
    await expect(avecOrganisation(A, () => stockage().get(b.cle))).rejects.toBeInstanceOf(AccesCleRefuse);
  });

  it("traversée de chemin : reste dans l'espace de l'organisation, jamais au-dessus", async () => {
    const orgOp = await televerser(A, "r7-rose4.png", "rose-4");
    // « <B>/../<clé de Exemple> » se réduit à « <B>/<clé de Exemple> » (inexistant) : rien de Exemple n'est servi à B.
    const r = await avecOrganisation(B, () =>
      filesRaw(new Request("http://local/x"), { params: { filename: [B, "..", orgOp.cle] } }),
    );
    expect(r.status).toBe(404);
    expect((await lireRaw(B, `../../${orgOp.cle}`)).status).toBe(404);
  });

  it("aucune écriture dans l'espace d'une autre organisation", async () => {
    await expect(avecOrganisation(B, () => stockage().put("r7-intrus.png", Buffer.from("x")))).rejects.toBeInstanceOf(AccesCleRefuse);
    await expect(avecOrganisation(A, () => stockage().put(`${B}/r7-intrus.png`, Buffer.from("x")))).rejects.toBeInstanceOf(AccesCleRefuse);
    expect(await readdir(dossier)).not.toContain("r7-intrus.png");
    expect(await readdir(path.join(dossier, B))).not.toContain("r7-intrus.png");
  });

  it("partage public (sans session) : servi dans l'organisation de la ligne, pour B comme pour Exemple", async () => {
    const b = await televerser(B, "r7-b5.png", "b-5");
    const orgOp = await televerser(A, "r7-rose5.png", "rose-5");
    const jetonB = randomBytes(18).toString("base64url");
    const jetonA = randomBytes(18).toString("base64url");
    await prismaPourOrg(prisma, B).partageFichier.create({ data: { organizationId: B, jeton: jetonB, documentId: b.doc.id } });
    await prismaPourOrg(prisma, A).partageFichier.create({ data: { organizationId: A, jeton: jetonA, documentId: orgOp.doc.id } });

    const rB = await partage(new Request("http://local/p"), { params: { jeton: jetonB, docId: b.doc.id } });
    expect(rB.status).toBe(200);
    expect(await rB.text()).toBe("b-5");
    const rA = await partage(new Request("http://local/p"), { params: { jeton: jetonA, docId: orgOp.doc.id } });
    expect(rA.status).toBe(200);
    expect(await rA.text()).toBe("rose-5");
    // Le jeton de Exemple ne sert pas le document de B.
    expect((await partage(new Request("http://local/p"), { params: { jeton: jetonA, docId: b.doc.id } })).status).toBe(404);
  });
});
