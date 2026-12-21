import { describe, expect, it } from "vitest";
import { etatConformite, type PieceConformite } from "./conformite";

const auj = new Date("2026-11-10T12:00:00Z");
const dans = (j: number) => new Date(auj.getTime() + j * 86_400_000);
const p = (type: PieceConformite["type"], expireLe: Date | null, statut: PieceConformite["statut"] = "VALIDE"): PieceConformite => ({ type, statut, expireLe });

describe("voyant de conformité", () => {
  it("aucune pièce → pas en règle, trois raisons", () => {
    const e = etatConformite([], auj);
    expect(e.voyant).toBe("non-conforme");
    expect(e.raisons).toHaveLength(3);
  });

  it("trois pièces valides loin de l'échéance → en règle", () => {
    expect(etatConformite([p("RBQ", dans(200)), p("CNESST", dans(60)), p("ASSURANCE", dans(365))], auj).voyant).toBe("conforme");
  });

  it("une pièce à 30 jours ou moins → expire bientôt", () => {
    const e = etatConformite([p("RBQ", dans(200)), p("CNESST", dans(12)), p("ASSURANCE", dans(365))], auj);
    expect(e.voyant).toBe("bientot");
    expect(e.raisons[0]).toContain("dans 12 j");
  });

  it("une pièce expirée → pas en règle", () => {
    const e = etatConformite([p("RBQ", dans(200)), p("CNESST", dans(-1)), p("ASSURANCE", dans(365))], auj);
    expect(e.voyant).toBe("non-conforme");
    expect(e.parType.CNESST.etat).toBe("expire");
  });

  it("une pièce À VÉRIFIER ou REFUSÉE ne compte pas (même envoyée par le sous-traitant)", () => {
    const e = etatConformite([p("RBQ", dans(200)), p("CNESST", dans(200), "A_VERIFIER"), p("ASSURANCE", dans(200), "REFUSE")], auj);
    expect(e.voyant).toBe("non-conforme");
    expect(e.parType.CNESST.etat).toBe("manquant");
  });

  it("le renouvellement fait foi : la pièce validée qui expire le plus tard", () => {
    const e = etatConformite([p("RBQ", dans(-30)), p("RBQ", dans(300)), p("CNESST", dans(90)), p("ASSURANCE", dans(90))], auj);
    expect(e.parType.RBQ.etat).toBe("valide");
    expect(e.voyant).toBe("conforme");
  });
});
