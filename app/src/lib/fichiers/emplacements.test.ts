import { describe, expect, it } from "vitest";
import { depotPour, ecrireEmplacement, lienEmplacement, lireEmplacement } from "./emplacements";

describe("emplacements du navigateur de fichiers", () => {
  it("relit ce qu'il écrit", () => {
    for (const l of ["recents", "non-classes", "dossiers", "clients", "prospects", "client:abc", "client:abc:PHOTO", "lead:x1:SOUMISSION", "dossier:f_1", "cat:FACTURE"]) {
      expect(ecrireEmplacement(lireEmplacement(l))).toBe(l);
    }
  });
  it("toute adresse inconnue ou piégée retombe sur l'accueil", () => {
    for (const l of [null, "", "client:", "client:abc:XYZ", "client:abc:PHOTO:plus", "dossier:../../etc", "cat:photo", "lead:a b", "inconnu", "dossier:a:PHOTO"]) {
      expect(lireEmplacement(l)).toEqual({ type: "accueil" });
    }
  });
  it("le lien de l'accueil est la page nue ; la recherche s'ajoute", () => {
    expect(lienEmplacement({ type: "accueil" })).toBe("/documents");
    expect(lienEmplacement({ type: "client", id: "c1", cat: "PHOTO" }, " plan ")).toBe("/documents?l=client%3Ac1%3APHOTO&q=plan");
  });
  it("on ne dépose que dans un vrai rangement", () => {
    expect(depotPour({ type: "recents" })).toBeNull();
    expect(depotPour({ type: "clients" })).toBeNull();
    expect(depotPour({ type: "dossiers" })).toEqual({ folderId: null });
    expect(depotPour({ type: "client", id: "c1", cat: null })).toEqual({ clientId: "c1", categorie: null });
    expect(depotPour({ type: "lead", id: "l1", cat: "PHOTO" })).toEqual({ leadId: "l1", categorie: "PHOTO" });
  });
});
