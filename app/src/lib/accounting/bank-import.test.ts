import { describe, expect, it } from "vitest";
import { nouvellesSelonJourMontant } from "./bank";

const j = (iso: string) => new Date(`${iso}T00:00:00Z`);
const tx = (ref: string, iso: string, montant: number, description = "x") => ({ refBanque: ref, date: j(iso), montant, description });

describe("nouvellesSelonJourMontant (libellé changé par le portail)", () => {
  it("libellé changé : même jour, même montant déjà en base = rien d'ajouté", () => {
    const portail = [tx("nouvelle-ref", "2026-11-19", -1.15, "SHOPIFY* 615396386 OTTAWA ON")];
    expect(nouvellesSelonJourMontant(portail, portail, [{ date: j("2026-11-19"), montant: -1.15 }])).toEqual([]);
  });
  it("4 frais identiques dans le portail, 1 en base = 3 ajoutés", () => {
    const portail = [1, 2, 3, 4].map((n) => tx(`r${n}`, "2026-11-07", -15.31));
    const inconnues = portail.slice(1);
    expect(nouvellesSelonJourMontant(portail, inconnues, [{ date: j("2026-11-07"), montant: -15.31 }])).toHaveLength(3);
  });
  it("vraie nouvelle transaction ajoutée", () => {
    const portail = [tx("a", "2026-11-20", -42)];
    expect(nouvellesSelonJourMontant(portail, portail, [{ date: j("2026-11-19"), montant: -42 }])).toHaveLength(1);
  });
});
