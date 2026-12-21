import { describe, it, expect } from "vitest";
import { validerPerte } from "./perdu";

describe("validerPerte", () => {
  it("refuse sans raison ou raison inconnue", () => {
    expect(validerPerte({ note: "Il a pris un autre" }).ok).toBe(false);
    expect(validerPerte({ raison: "Pas aimé", note: "Il a pris un autre" }).ok).toBe(false);
  });
  it("refuse une note vide ou trop courte", () => {
    expect(validerPerte({ raison: "Prix trop élevé", note: "   " }).ok).toBe(false);
    expect(validerPerte({ raison: "Prix trop élevé", note: "ok" }).ok).toBe(false);
    expect(validerPerte(null).ok).toBe(false);
  });
  it("accepte et nettoie", () => {
    const r = validerPerte({ raison: "Prix trop élevé", note: "  Écart de 4 000 $ avec le concurrent  " });
    expect(r).toEqual({ ok: true, info: { raison: "Prix trop élevé", note: "Écart de 4 000 $ avec le concurrent" } });
  });
});
