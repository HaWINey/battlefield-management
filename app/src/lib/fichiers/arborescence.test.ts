import { describe, expect, it } from "vitest";
import { dossierDe, dossiersACreer, dossiersEtAncetres, nomDossier, nomSeul, segments } from "./arborescence";

describe("arborescence d'un dossier téléversé", () => {
  it("liste les dossiers, parents d'abord, sans doublon", () => {
    expect(
      dossiersACreer(["Chantier/Photos/a.jpg", "Chantier/Photos/b.jpg", "Chantier/Plans/p.pdf", "Chantier/lisez-moi.txt", "seul.txt"]),
    ).toEqual(["Chantier", "Chantier/Photos", "Chantier/Plans"]);
  });

  it("un fichier sans dossier ne crée rien", () => {
    expect(dossiersACreer(["a.zip", "b.pdf"])).toEqual([]);
    expect(dossierDe("a.zip")).toBe("");
  });

  it("dossier parent d'un fichier", () => {
    expect(dossierDe("Chantier/Photos/a.jpg")).toBe("Chantier/Photos");
    expect(dossierDe("/Chantier/a.jpg")).toBe("Chantier");
  });

  it("ignore « .. », « . », barres en trop et barres inverses (aucune remontée)", () => {
    expect(segments("../../etc//./passwd")).toEqual(["etc", "passwd"]);
    expect(dossiersACreer(["a\\b\\c.txt"])).toEqual(["a", "a/b"]);
  });

  it("nom affiché = dernier segment, 120 caractères max", () => {
    expect(nomDossier("Chantier/Photos")).toBe("Photos");
    expect(nomDossier("x".repeat(200)).length).toBe(120);
  });

  it("serveur : chemins de DOSSIERS gardés en entier, ancêtres ajoutés (défaut vu en essai : le dernier niveau était perdu)", () => {
    const client = dossiersACreer(["Chantier/Photos/a.png", "Chantier/Plans/Étage 2/note.txt", "Chantier/lisez-moi.txt"]);
    expect(client).toEqual(["Chantier", "Chantier/Photos", "Chantier/Plans", "Chantier/Plans/Étage 2"]);
    expect(dossiersEtAncetres(client)).toEqual(client);
    expect(dossiersEtAncetres(["a/b/c"])).toEqual(["a", "a/b", "a/b/c"]);
  });

  it("nom du fichier sans son chemin", () => {
    expect(nomSeul("Chantier Test/Plans/plan.pdf")).toBe("plan.pdf");
    expect(nomSeul("plan.pdf")).toBe("plan.pdf");
    expect(nomSeul("C:\\x\\y.txt")).toBe("y.txt");
  });
});
