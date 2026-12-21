import { describe, it, expect } from "vitest";
import sharp from "sharp";
// eslint-disable-next-line @typescript-eslint/no-require-imports -- pdf-parse : entrée CJS sans types
const pdfParse = require("pdf-parse/lib/pdf-parse.js") as (b: Buffer) => Promise<{ numpages: number; text: string }>;
import { CUISINE } from "./exemples";
import { rendrePlanSvg } from "./plan-svg";
import { planPng } from "./plan-png";
import { resumePiece } from "./dossier-resume";
import { rendreDossierPdf } from "./dossier-pdf";
import { construireScene3d } from "./scene-3d";
import { FINIS_DEFAUT } from "./finis";
import { IDENTITE_OPERATRICE } from "@/lib/organisation/identites.test.data";
import { NON_MESUREE } from "./types";
import type { DonneesDossier, PagePlan } from "./dossier";
import { validerVues } from "./dossier-vues";
import { LEGENDES_VUES_3D } from "./format-vues-3d";

// Node ≥ 20 seulement (sharp 0.35) : exclu sur l'hôte en Node 18 par vitest.config.ts.
async function donnees(vues?: { a?: Buffer[]; b?: Buffer[] }): Promise<DonneesDossier> {
  const png = await planPng(rendrePlanSvg(CUISINE, { unite: "cm" }), 800);
  const scene = construireScene3d(CUISINE);
  const vide = { ...CUISINE, nom: "Salle d'eau", murs: CUISINE.murs.map((m) => ({ ...m, longueur: NON_MESUREE })) };
  const page = (cle: string, titre: string, details: string[], v?: Buffer[]): PagePlan => ({ cle, titre, details, png, scene, finis: FINIS_DEFAUT, ...(v ? { vues3d: v } : {}) });
  return {
    client: { nom: "Client Test", adresse: "1 rue Test, Québec G1A 1A1" },
    projet: "Rénovation — Cuisine",
    date: "9 octobre 2026",
    pieces: [resumePiece(CUISINE, "cm"), resumePiece(vide, "cm")],
    plans: [
      page("f1:a", "Cuisine — Option A", ["Murs retirés : mur 2."], vues?.a),
      page("f1:b", "Cuisine — Option B", ["Finis — armoires : Blanc mat."], vues?.b),
    ],
  };
}
/** Une vue telle que le serveur l'insère : PNG envoyé par le navigateur, passé par validerVues (ré-encodé). */
async function vueReencodee(fond = "#dfe3e8"): Promise<Buffer> {
  const png = await sharp({ create: { width: 1600, height: 1000, channels: 3, background: fond } }).png().toBuffer();
  const m = await validerVues([{ cle: "x", image: `data:image/png;base64,${png.toString("base64")}` }], new Set(["x"]));
  return m.get("x")![0];
}
/** Nombre d'images RÉELLEMENT embarquées dans le PDF. */
const imagesDans = (pdf: Buffer) => (pdf.toString("latin1").match(/\/Subtype\s*\/Image/g) ?? []).length;
/** Pages en paysage (Letter couché : 792 × 612 pt). */
const paysages = (pdf: Buffer) => (pdf.toString("latin1").match(/\/MediaBox\s*\[\s*0 0 792 612\s*\]/g) ?? []).length;
/** Trois vues DIFFÉRENTES (le moteur PDF dédoublonne les images identiques). */
const troisVues = () => Promise.all(["#dfe3e8", "#c026d3", "#2563eb"].map((c) => vueReencodee(c)));

describe("dossier de plans — PDF", () => {
  it("garde + résumé + une page par plan ; avertissement sur chaque plan ; AUCUN prix", async () => {
    const { numpages, text } = await pdfParse(await rendreDossierPdf(await donnees(), IDENTITE_OPERATRICE));
    expect(numpages).toBe(4);
    expect(text).toContain("Aménagement intérieur");
    expect(text).toContain("Client Test");
    expect(text).toContain("Mesures non relevées");
    expect(text.match(/Concept préliminaire — mesures à confirmer sur place/g)?.length).toBe(2);
    expect(text).not.toContain("$");
    expect(text.toLowerCase()).not.toContain("prix");
  });

  it("SANS image : exactement le même PDF (pages et texte), vues absentes ou liste vide ; aucune page « Vues 3D »", async () => {
    const sans = await pdfParse(await rendreDossierPdf(await donnees(), IDENTITE_OPERATRICE));
    const vide = await pdfParse(await rendreDossierPdf(await donnees({ a: [], b: [] }), IDENTITE_OPERATRICE));
    expect(vide.numpages).toBe(sans.numpages);
    expect(vide.text).toBe(sans.text);
    expect(sans.text).not.toContain("Vues 3D");
  });

  it("AVEC vues : UNE page de plus (paysage, 3 vues étiquetées) APRÈS la page du plan concerné, même avertissement ; aucun prix", async () => {
    const pdf = await rendreDossierPdf(await donnees({ a: await troisVues() }), IDENTITE_OPERATRICE);
    const { numpages, text } = await pdfParse(pdf);
    expect(numpages).toBe(5); // les trois vues tiennent sur UNE page ; l'option B, sans vues, n'ajoute rien
    expect(paysages(pdf)).toBe(1); // seule la page des vues est en paysage
    for (const l of LEGENDES_VUES_3D) expect(text).toContain(l);
    expect(LEGENDES_VUES_3D).toEqual(["Vue d'ensemble", "Vue intérieure 1 sur 2", "Vue intérieure 2 sur 2"]);
    expect(text).toContain("Vues 3D — Cuisine — Option A");
    expect(text).not.toContain("Vues 3D — Cuisine — Option B");
    expect(text.indexOf("Vues 3D — Cuisine — Option A")).toBeGreaterThan(text.indexOf("Murs retirés : mur 2."));
    expect(text.indexOf("Vues 3D — Cuisine — Option A")).toBeLessThan(text.indexOf("Cuisine — Option B"));
    expect(text.match(/Concept préliminaire — mesures à confirmer sur place/g)?.length).toBe(3);
    expect(text).not.toContain("$");
    expect(text.toLowerCase()).not.toContain("prix");
  });

  it("CONCORDANCE : les vues ré-encodées par validerVues s'embarquent VRAIMENT dans le PDF (format déclaré = format produit)", async () => {
    const sansVues = imagesDans(await rendreDossierPdf(await donnees(), IDENTITE_OPERATRICE));
    // Trois images DIFFÉRENTES : le moteur PDF dédoublonne les images identiques.
    const avec = imagesDans(await rendreDossierPdf(await donnees({ a: await troisVues() }), IDENTITE_OPERATRICE));
    // Si le PDF déclarait un autre format que celui produit par le ré-encodage, ces images
    // seraient rejetées par le moteur PDF (bug « SOI not found ») et le compte ne monterait pas.
    expect(avec - sansVues).toBe(3);
  });

  it("TROIS IMAGES DIFFÉRENTES par page : toutes les trois sont dans le PDF ; trois images identiques n'en donneraient qu'UNE", async () => {
    const sansVues = imagesDans(await rendreDossierPdf(await donnees(), IDENTITE_OPERATRICE));
    const trois = await troisVues();
    // Les MÊMES trois images sur deux pages : dédoublonnées d'une page à l'autre → +3 seulement.
    expect(imagesDans(await rendreDossierPdf(await donnees({ a: trois, b: [...trois].reverse() }), IDENTITE_OPERATRICE))).toBe(sansVues + 3);
    // Deux pages, six vues toutes différentes → +6.
    const autres = await Promise.all(["#111827", "#16a34a", "#f59e0b"].map((c) => vueReencodee(c)));
    expect(imagesDans(await rendreDossierPdf(await donnees({ a: trois, b: autres }), IDENTITE_OPERATRICE))).toBe(sansVues + 6);
    // Le piège : le moteur PDF DÉDOUBLONNE. Trois fois la même image → une seule image de plus.
    // Un compte de +3 par page prouve donc que les trois vues d'une page sont différentes entre elles.
    expect(imagesDans(await rendreDossierPdf(await donnees({ a: [trois[0], trois[0], trois[0]] }), IDENTITE_OPERATRICE))).toBe(sansVues + 1);
  });
});
