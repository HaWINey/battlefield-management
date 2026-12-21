import { describe, expect, it } from "vitest";
import { ecrireMarques, lireMarques, marqueADemolir, texteLibre } from "./marques";

describe("marques du relevé guidé dans la note", () => {
  it("lit une marque et ignore les paires mal formées", () => {
    expect(lireMarques("Cadre abîmé [guide sens=GAUCHE_TIRANT; cadrage=89; X=1; vide=]")).toEqual({ sens: "GAUCHE_TIRANT", cadrage: "89" });
    expect(lireMarques(null)).toEqual({});
    expect(lireMarques("rien")).toEqual({});
    expect(lireMarques("[guide]")).toEqual({});
  });

  it("garde le texte libre et réécrit la marque, clés triées", () => {
    const n = ecrireMarques("Cadre abîmé en bas.", { sens: "DROITE_POUSSANT", cadrage: 89 });
    expect(n).toBe("Cadre abîmé en bas. [guide cadrage=89; sens=DROITE_POUSSANT]");
    expect(texteLibre(n)).toBe("Cadre abîmé en bas.");
    // Fusion : une clé changée, une retirée.
    const n2 = ecrireMarques(n, { cadrage: null, demolir: 1 });
    expect(n2).toBe("Cadre abîmé en bas. [guide demolir=1; sens=DROITE_POUSSANT]");
    // Même entrée → même sortie (stable).
    expect(ecrireMarques(n2, {})).toBe(n2);
  });

  it("retire la marque quand il n'y a plus rien, et rend null si la note est vide", () => {
    expect(ecrireMarques("[guide sens=AUCUN]", { sens: null })).toBeNull();
    expect(ecrireMarques(null, {})).toBeNull();
    expect(ecrireMarques("  ", { sorte: "ARCHE" })).toBe("[guide sorte=ARCHE]");
  });

  it("refuse une valeur dangereuse (crochets, espaces) sans planter", () => {
    expect(ecrireMarques(null, { sens: "a]b" })).toBeNull();
    expect(ecrireMarques(null, { sens: "deux mots" })).toBeNull();
  });

  it("reconnaît « à démolir » écrit à la main ou marqué, sauf une négation", () => {
    expect(marqueADemolir({ nom: "Comptoir à démolir" })).toBe(true);
    expect(marqueADemolir({ note: "Démolition complète" })).toBe(true);
    expect(marqueADemolir({ note: "[guide demolir=1]" })).toBe(true);
    expect(marqueADemolir({ note: "Ne pas démolir, on garde" })).toBe(false);
    expect(marqueADemolir({ note: "à démolir [guide demolir=0]" })).toBe(false);
    expect(marqueADemolir({ nom: "Armoire du bas existante" })).toBe(false);
    expect(marqueADemolir({})).toBe(false);
  });
});
