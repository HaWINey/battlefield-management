import { describe, expect, it } from "vitest";
import { DUREE_BROUILLON_MS, brouillonPerime, cleBrouillon, ecrireBrouillon, effacerBrouillon, lireBrouillon, purgerBrouillons } from "./use-brouillon";

/** L5-05 : brouillon local des formulaires du terrain. */
describe("brouillon local", () => {
  it("clé par formulaire, projet et jour (parties vides ignorées)", () => {
    expect(cleBrouillon("rapport", "p1", "2026-12-16")).toBe("brouillon:rapport:p1:2026-12-16");
    expect(cleBrouillon("imprevu", "p1")).toBe("brouillon:imprevu:p1");
    expect(cleBrouillon("deficience", "p1", null, undefined)).toBe("brouillon:deficience:p1");
  });

  it("purge : un brouillon de plus de 7 jours (ou illisible) est effacé, pas repris", () => {
    const maintenant = 10 * DUREE_BROUILLON_MS;
    expect(brouillonPerime({ valeur: {}, majLe: maintenant - 1_000 }, maintenant)).toBe(false);
    expect(brouillonPerime({ valeur: {}, majLe: maintenant - DUREE_BROUILLON_MS - 1 }, maintenant)).toBe(true);
    expect(brouillonPerime(null, maintenant)).toBe(true);
    expect(brouillonPerime({ valeur: {} }, maintenant)).toBe(true);
  });

  it("sans IndexedDB (navigation privée, serveur) : aucun brouillon, aucune erreur", async () => {
    expect(await lireBrouillon("brouillon:rapport:p1")).toBeNull();
    await expect(ecrireBrouillon("brouillon:rapport:p1", { fait: "x" })).resolves.toBeNull();
    await expect(effacerBrouillon("brouillon:rapport:p1")).resolves.toBeNull();
    await expect(purgerBrouillons()).resolves.toBeUndefined();
  });
});
