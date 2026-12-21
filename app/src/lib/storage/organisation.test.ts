import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  AccesCleRefuse,
  CleInvalide,
  cleAppartientA,
  cleOrganisation,
  cleTeleversement,
  organisationDeCle,
  organisationProprietaire,
  prefixeDeCle,
  prefixeOrganisation,
} from "./cle";
import { nouvelleCle, stockage } from "./index";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { cleAffichage } from "@/lib/images/heic";
import { cleMiniature } from "@/lib/file-serve";
import { planEffacement } from "@/lib/fichiers/effacement";
// Module 13 : quota de stockage hors sujet ici (aucune limite).
vi.mock("@/lib/acces/stockage", () => ({ regleStockage: async () => null }));

/** Étape 7 R7 : clés rangées par organisation ; Exemple (opératrice) garde exactement ses chemins. */
const OPERATRICE = "org_principale";
const B = "cm3b0000000000000000000bb"; // forme d'un cuid de Prisma
const C = "org_test_fichiers_c";

describe("construction des clés par organisation", () => {
  it("Exemple : aucun préfixe, clés identiques à avant", () => {
    expect(prefixeOrganisation(OPERATRICE)).toBe("");
    for (const c of ["uuid.png", "rendus-ia/x.jpg", "visualiseur/id/avant.jpg", "signature-x.png", "portail-x.jpg"]) {
      expect(cleOrganisation(OPERATRICE, c)).toBe(c);
    }
  });

  it("autre organisation : « <organizationId>/ » devant toute nouvelle clé", () => {
    expect(prefixeOrganisation(B)).toBe(`${B}/`);
    expect(cleOrganisation(B, "uuid.png")).toBe(`${B}/uuid.png`);
    expect(cleOrganisation(C, "rendus-ia/x.jpg")).toBe(`${C}/rendus-ia/x.jpg`);
  });

  it("refuse une traversée, un chemin absolu, un double préfixe ou le préfixe d'une autre", () => {
    for (const c of ["../x", "/etc/passwd", "a/../b", "a\\b", "", "a//b"]) expect(() => cleOrganisation(B, c)).toThrow(CleInvalide);
    expect(() => cleOrganisation(B, `${C}/x.png`)).toThrow(CleInvalide); // B n'écrit jamais chez C
    expect(() => cleOrganisation(OPERATRICE, `${B}/x.png`)).toThrow(CleInvalide); // ni Exemple chez B
    expect(() => cleOrganisation(B, `${B}/x.png`)).toThrow(CleInvalide); // jamais de double préfixe
  });

  it("refuse un identifiant d'organisation qui n'en a pas la forme", () => {
    for (const o of ["", "..", "a/b", "rendus-ia", "ORG_X", ".thumbs"]) expect(() => prefixeOrganisation(o)).toThrow(CleInvalide);
  });

  it("reconnaît le propriétaire d'une clé ; sous-dossiers internes et noms de Exemple = opératrice", () => {
    expect(organisationDeCle(`${B}/x.png`)).toBe(B);
    expect(organisationDeCle(`${C}/.thumbs/d-w480.webp`)).toBe(C);
    for (const c of ["x.png", "rendus-ia/x.jpg", "visualiseur/0f/a.jpg", ".thumbs/d-w96.webp", ".affichage/a.jpg", "org_principale/x.png", B]) {
      expect(organisationDeCle(c)).toBeNull();
    }
    expect(organisationProprietaire("x.png")).toBe(OPERATRICE);
    expect(organisationProprietaire(`${B}/x.png`)).toBe(B);
    expect(prefixeDeCle(`${B}/x.png`)).toBe(`${B}/`);
    expect(prefixeDeCle("x.png")).toBe("");
  });

  it("appartenance : Exemple = racine seulement ; une autre organisation = son préfixe seulement", () => {
    expect(cleAppartientA("x.png", OPERATRICE)).toBe(true);
    expect(cleAppartientA(`${B}/x.png`, OPERATRICE)).toBe(false);
    expect(cleAppartientA(`${B}/x.png`, B)).toBe(true);
    expect(cleAppartientA(`${B}/x.png`, C)).toBe(false);
    expect(cleAppartientA("x.png", B)).toBe(false); // la racine de Exemple n'est jamais à B
  });

  it("cleTeleversement : Exemple inchangée (dernier segment) ; préfixe d'organisation gardé, sans traversée", () => {
    expect(cleTeleversement("abc.pdf")).toBe("abc.pdf");
    expect(cleTeleversement("../../etc/passwd")).toBe("passwd");
    expect(cleTeleversement("rendus-ia/x.jpg")).toBe("x.jpg");
    expect(cleTeleversement(`${B}/abc.pdf`)).toBe(`${B}/abc.pdf`);
    expect(cleTeleversement(`${B}/../../${C}/abc.pdf`)).toBe(`${B}/abc.pdf`);
    expect(cleTeleversement(`${B}/sous/dossier/abc.pdf`)).toBe(`${B}/abc.pdf`);
    expect(() => cleTeleversement(`${B}/..`)).toThrow(CleInvalide);
  });

  it("dérivés (miniature, JPEG d'un HEIC) rangés dans l'espace du fichier source", () => {
    expect(cleMiniature("a.jpg", "doc1", 480)).toBe(".thumbs/doc1-w480.webp");
    expect(cleMiniature(`${B}/a.jpg`, "doc1", 480)).toBe(`${B}/.thumbs/doc1-w480.webp`);
    expect(cleAffichage("a.HEIC")).toBe(".affichage/a.HEIC.jpg");
    expect(cleAffichage(`${B}/a.HEIC`)).toBe(`${B}/.affichage/a.HEIC.jpg`);
  });

  it("effacement : un nom préfixé garde son préfixe (jamais le fichier homonyme de Exemple)", () => {
    const p = planEffacement([{ nomInterne: `${B}/a.jpg` }, { nomInterne: "a.jpg" }, { nomInterne: `${B}/.thumbs` }], new Set([`${B}/a.jpg`]), new Set());
    expect(p.fichiers).toEqual(["a.jpg"]);
  });
});

describe("stockage gardé par organisation (pilote local)", () => {
  let dossier: string;
  const ancien = process.env.UPLOAD_DIR;
  beforeAll(async () => {
    dossier = await mkdtemp(path.join(tmpdir(), "stockage-org-"));
    process.env.UPLOAD_DIR = dossier;
  });
  afterAll(async () => {
    process.env.UPLOAD_DIR = ancien;
    await rm(dossier, { recursive: true, force: true });
  });

  it("nouvelleCle : organisation active (Exemple sans préfixe, B préfixée)", async () => {
    expect(await nouvelleCle("u.png")).toBe("u.png"); // sans session : opératrice
    expect(await avecOrganisation(OPERATRICE, () => nouvelleCle("u.png"))).toBe("u.png");
    expect(await avecOrganisation(B, () => nouvelleCle("u.png"))).toBe(`${B}/u.png`);
    expect(await nouvelleCle("u.png", C)).toBe(`${C}/u.png`);
  });

  it("chaque organisation lit et écrit son espace ; jamais celui d'une autre", async () => {
    await avecOrganisation(OPERATRICE, () => stockage().put("orgOp.txt", Buffer.from("orgOp")));
    const cleB = await avecOrganisation(B, async () => {
      const k = await nouvelleCle("b.txt");
      await stockage().put(k, Buffer.from("b"));
      return k;
    });
    expect(cleB).toBe(`${B}/b.txt`);
    // Rangement réel sur le disque : Exemple à la racine, B dans son dossier.
    expect((await readdir(dossier)).sort()).toEqual([B, "orgOp.txt"].sort());
    expect(await readdir(path.join(dossier, B))).toEqual(["b.txt"]);

    expect((await avecOrganisation(B, () => stockage().get(cleB))).toString()).toBe("b");
    expect((await avecOrganisation(OPERATRICE, () => stockage().get("orgOp.txt"))).toString()).toBe("orgOp");
    // Croisements refusés, en lecture comme en écriture.
    await expect(avecOrganisation(OPERATRICE, () => stockage().get(cleB))).rejects.toBeInstanceOf(AccesCleRefuse);
    await expect(avecOrganisation(C, () => stockage().get(cleB))).rejects.toBeInstanceOf(AccesCleRefuse);
    await expect(avecOrganisation(B, () => stockage().get("orgOp.txt"))).rejects.toBeInstanceOf(AccesCleRefuse);
    await expect(avecOrganisation(C, () => stockage().put(`${B}/intrus.txt`, Buffer.from("x")))).rejects.toBeInstanceOf(AccesCleRefuse);
    await expect(avecOrganisation(B, () => stockage().put("intrus.txt", Buffer.from("x")))).rejects.toBeInstanceOf(AccesCleRefuse);
    await expect(avecOrganisation(B, () => stockage().delete("orgOp.txt"))).rejects.toBeInstanceOf(AccesCleRefuse);
    await expect(avecOrganisation(OPERATRICE, () => stockage().deletePrefix(`${B}/`))).rejects.toBeInstanceOf(AccesCleRefuse);
    await expect(avecOrganisation(B, () => stockage().list(""))).rejects.toBeInstanceOf(AccesCleRefuse);
    await expect(avecOrganisation(B, () => stockage().put("../evasion.txt", Buffer.from("x")))).rejects.toBeInstanceOf(CleInvalide);
    expect((await readdir(dossier)).sort()).toEqual([B, "orgOp.txt"].sort()); // rien d'écrit par les refus

    // Organisation explicite (entrée sans session, ligne trouvée) : même règle.
    expect((await stockage(B).get(cleB)).toString()).toBe("b");
    await expect(stockage(C).exists(cleB)).rejects.toBeInstanceOf(AccesCleRefuse);

    // Liste de la racine par Exemple : jamais les fichiers de B.
    const vus = (await avecOrganisation(OPERATRICE, () => stockage().list(""))).map((e) => e.cle);
    expect(vus).toEqual(["orgOp.txt"]);
    expect((await avecOrganisation(B, () => stockage().list(`${B}/`))).map((e) => e.cle)).toEqual([cleB]);
  });
});
