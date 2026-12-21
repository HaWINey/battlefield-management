import { describe, expect, it } from "vitest";
import { planEffacement } from "./effacement";

describe("planEffacement", () => {
  it("efface le fichier et les miniatures d'un document supprimé que plus rien n'utilise", () => {
    const p = planEffacement([{ docId: "doc1", nomInterne: "a.jpg" }], new Set(), new Set());
    expect(p).toEqual({ fichiers: ["a.jpg"], miniaturesDe: ["doc1"] });
  });

  it("ne touche JAMAIS un fichier encore référencé (PDF partagé Document + devis)", () => {
    const p = planEffacement([{ docId: "doc1", nomInterne: "devis.pdf" }], new Set(["devis.pdf"]), new Set());
    expect(p.fichiers).toEqual([]);
    expect(p.miniaturesDe).toEqual(["doc1"]);
  });

  it("garde les miniatures d'un document qui existe encore", () => {
    const p = planEffacement([{ docId: "doc1", nomInterne: "a.jpg" }], new Set(["a.jpg"]), new Set(["doc1"]));
    expect(p).toEqual({ fichiers: [], miniaturesDe: [] });
  });

  it("ignore les noms vides, les traversées et les dossiers cachés ; dédoublonne", () => {
    const p = planEffacement(
      [
        { nomInterne: null },
        { nomInterne: "" },
        { nomInterne: "../../etc/passwd" },
        { nomInterne: ".thumbs" },
        { nomInterne: ".." },
        { nomInterne: "sig.png" },
        { nomInterne: "sig.png" },
      ],
      new Set(),
      new Set(),
    );
    // « ../../etc/passwd » se réduit à « passwd » dans le dossier des téléversements (cleTeleversement fait pareil).
    expect(p.fichiers.sort()).toEqual(["passwd", "sig.png"]);
    expect(p.miniaturesDe).toEqual([]);
  });
});
