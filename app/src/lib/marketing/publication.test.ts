import { describe, expect, it } from "vitest";
import { contientUnPrix, reglagesPour, resumeParType, tauxInteraction, texteVersHtml, trierPerf, type PerfPublication } from "./publication";

describe("texteVersHtml", () => {
  it("paragraphes, échappement, lignes vides fusionnées", () => {
    expect(texteVersHtml("Bonjour <toi> & co\n\n\n\nLigne 2\n")).toBe("<p>Bonjour &lt;toi&gt; &amp; co</p><p></p><p>Ligne 2</p>");
    expect(texteVersHtml("Un\r\nDeux")).toBe("<p>Un</p><p>Deux</p>");
  });
});

describe("contientUnPrix", () => {
  it("détecte les montants", () => {
    for (const t of ["À partir de 2 500 $", "$2500", "45$/pi²", "1,5 k$", "seulement 300 dollars", "12 000 $ + taxes"]) expect(contientUnPrix(t)).toBe(true);
  });
  it("ignore les autres nombres", () => {
    for (const t of ["Licence RBQ 1234-5678-9-01", "418-555-0142", "Depuis 2019", "3 jours de travaux", "100 % satisfait"]) expect(contientUnPrix(t)).toBe(false);
  });
});

describe("reglagesPour", () => {
  it("par réseau", () => {
    expect(reglagesPour("facebook", { titreFacebook: "T" })).toEqual({ __type: "facebook", post_type: "post", title: "T" });
    expect(reglagesPour("instagram", { instagramType: "story" })).toEqual({ __type: "instagram", post_type: "story" });
    expect(reglagesPour("linkedin-page")).toEqual({ __type: "linkedin-page" });
    expect(reglagesPour("tiktok")).toMatchObject({ __type: "tiktok", privacy_level: "SELF_ONLY", content_posting_method: "DIRECT_POST" });
  });
});

const p = (o: Partial<PerfPublication>): PerfPublication => ({
  reseau: "instagram", id: "x", date: "2026-11-01T00:00:00Z", type: "REELS", texte: "", lien: null, vues: null, portee: null, interactions: null,
  jaime: null, commentaires: null, partages: null, enregistrements: null, clics: null, tempsMoyenVisionnementS: null, ...o,
});

describe("performances", () => {
  it("taux, tri et résumé par type", () => {
    expect(tauxInteraction({ interactions: 38, portee: 1039 })).toBe(0.037);
    expect(tauxInteraction({ interactions: 3, portee: 0 })).toBeNull();
    const l = [p({ id: "a", vues: 10, portee: 100, interactions: 50 }), p({ id: "b", vues: 1673, portee: 1039, interactions: 38 }), p({ id: "c", type: "IMAGE", vues: null })];
    expect(trierPerf(l, "vues").map((x) => x.id)).toEqual(["b", "a", "c"]);
    expect(trierPerf(l, "taux")[0].id).toBe("a");
    expect(resumeParType(l)).toEqual([
      { reseau: "instagram", type: "REELS", publications: 2, vuesMoyennes: 842, porteeMoyenne: 570, interactionsMoyennes: 44 },
      { reseau: "instagram", type: "IMAGE", publications: 1, vuesMoyennes: null, porteeMoyenne: null, interactionsMoyennes: null },
    ]);
  });
});
