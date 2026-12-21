import { describe, it, expect } from "vitest";
import sharp from "sharp";
import { MAX_CORPS_OCTETS, RefusVues, validerVues, verifierTailleCorps } from "./dossier-vues";
import { FORMAT_VUES_3D } from "./format-vues-3d";

// Node ≥ 20 seulement (sharp 0.35) : exclu sur l'hôte en Node 18 par vitest.config.ts.
const png = async (l: number, h: number) =>
  `data:image/png;base64,${(await sharp({ create: { width: l, height: h, channels: 3, background: "#c026d3" } }).png().toBuffer()).toString("base64")}`;
const cles = new Set(["f1:piece", "f1:v1"]);
const refus = async (p: Promise<unknown>) => {
  try { await p; } catch (e) { if (e instanceof RefusVues) return { statut: e.statut, message: e.message }; throw e; }
  return null;
};

describe("dossier — validation des vues 3D reçues (route exposée par le tunnel)", () => {
  it("plus de 36 images → 413, message en français", async () => {
    const img = await png(10, 10);
    const r = await refus(validerVues(Array.from({ length: 37 }, () => ({ cle: "f1:piece", image: img })), cles));
    expect(r).toEqual({ statut: 413, message: "Trop d'images : 36 vues 3D au maximum." });
  });

  it("corps de plus de 16 Mo → 413", () => {
    expect(() => verifierTailleCorps(MAX_CORPS_OCTETS + 1)).toThrow(RefusVues);
    try { verifierTailleCorps(MAX_CORPS_OCTETS + 1); } catch (e) { expect((e as RefusVues).statut).toBe(413); expect((e as Error).message).toMatch(/16 Mo/); }
    expect(() => verifierTailleCorps(MAX_CORPS_OCTETS)).not.toThrow();
  });

  it("préfixe autre que data:image/png;base64, → 400", async () => {
    const jpeg = (await sharp({ create: { width: 10, height: 10, channels: 3, background: "#fff" } }).jpeg().toBuffer()).toString("base64");
    expect((await refus(validerVues([{ cle: "f1:piece", image: `data:image/jpeg;base64,${jpeg}` }], cles)))?.statut).toBe(400);
    expect((await refus(validerVues([{ cle: "f1:piece", image: "javascript:alert(1)" }], cles)))?.statut).toBe(400);
  });

  it("annoncé PNG mais autre chose après décodage (JPEG) → 400", async () => {
    const jpeg = (await sharp({ create: { width: 10, height: 10, channels: 3, background: "#fff" } }).jpeg().toBuffer()).toString("base64");
    const r = await refus(validerVues([{ cle: "f1:piece", image: `data:image/png;base64,${jpeg}` }], cles));
    expect(r?.statut).toBe(400);
    expect(r?.message).toMatch(/PNG/);
  });

  it("octets illisibles → 400", async () => {
    const r = await refus(validerVues([{ cle: "f1:piece", image: "data:image/png;base64,AAAAAAAA" }], cles));
    expect(r).toEqual({ statut: 400, message: "Vue 3D illisible : ce n'est pas une image PNG valide." });
  });

  it("PNG de plus de 2400 × 2400 → 400", async () => {
    expect((await refus(validerVues([{ cle: "f1:piece", image: await png(2401, 100) }], cles)))?.statut).toBe(400);
    expect((await refus(validerVues([{ cle: "f1:piece", image: await png(100, 2401) }], cles)))?.message).toMatch(/2400/);
  });

  it("forme invalide (pas une liste, champs manquants) → 400", async () => {
    expect((await refus(validerVues("n'importe quoi", cles)))?.statut).toBe(400);
    expect((await refus(validerVues([{ cle: 3, image: 4 }], cles)))?.statut).toBe(400);
  });

  it("clé inconnue ignorée en silence ; au plus 3 vues par page ; aucune vue → rien", async () => {
    const img = await png(40, 25);
    const m = await validerVues([
      { cle: "page-inventee", image: img },
      { cle: "f1:v1", image: img }, { cle: "f1:v1", image: img }, { cle: "f1:v1", image: img }, { cle: "f1:v1", image: img },
    ], cles);
    expect([...m.keys()]).toEqual(["f1:v1"]);
    expect(m.get("f1:v1")!.length).toBe(3);
    expect((await validerVues(undefined, cles)).size).toBe(0);
  });

  it("RE-ENCODAGE : les octets insérés ne sont jamais ceux reçus (PNG produit par sharp)", async () => {
    const img = await png(1600, 1000);
    const recu = Buffer.from(img.split(",")[1], "base64");
    const propre = (await validerVues([{ cle: "f1:piece", image: img }], cles)).get("f1:piece")![0];
    expect(propre.equals(recu)).toBe(false);
    expect(FORMAT_VUES_3D).toBe("png"); // décision : PNG d'un bout à l'autre
    expect((await sharp(propre).metadata()).format).toBe(FORMAT_VUES_3D);
    expect((await sharp(propre).metadata()).width).toBe(1600);
  });
});
