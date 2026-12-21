import { describe, expect, it } from "vitest";
import { choixEnVigueur } from "./choix-soumission";

describe("choixEnVigueur", () => {
  it("lit versements, garantie, recommandation du brouillon et le prix des options", () => {
    const c = choixEnVigueur({ draft: { acomptePct: 30, versements: [30, 30, 40], garantie: { active: true, dureeMois: 12, texte: null }, recommandee: 2 } }, "AVANT_TAXES", "LES_DEUX");
    expect(c).toEqual({
      versements: [30, 30, 40],
      garantie: { active: true, dureeMois: 12, texte: null },
      recommandee: 2,
      conception: "aucun configurateur lié",
      format: "simple",
      affichagePrixOptions: { enVigueur: "AVANT_TAXES", choixDuDevis: "AVANT_TAXES" },
    });
  });

  it("ancien brouillon : acompte seul, garantie2ans, pas de recommandation ; prix = réglage de l'entreprise", () => {
    const c = choixEnVigueur({ draft: { acomptePct: 20, garantie2ans: true } }, null, "TAXES_INCLUSES");
    expect(c).toMatchObject({ versements: [20, 80], garantie: { active: true, dureeMois: 24 }, recommandee: null, affichagePrixOptions: { enVigueur: "TAXES_INCLUSES", choixDuDevis: null } });
  });

  it("conception (G3) : incluse, écartée ou aucune", () => {
    expect(choixEnVigueur({ draft: { acomptePct: 20, conception: { configurateurId: "c", version: 1 } } }, null, null).conception).toBe("incluse");
    expect(choixEnVigueur({ draft: { acomptePct: 20, sansConception: true } }, null, null).conception).toBe("écartée");
  });

  it("choixMcp lit `conception` (booléen seulement)", async () => {
    const { choixMcp } = await import("./choix-soumission");
    expect(choixMcp({ conception: false }).conception).toBe(false);
    expect(choixMcp({ conception: "oui" }).conception).toBeNull();
  });

  it("garantie retirée", () => {
    expect(choixEnVigueur({ draft: { acomptePct: 20, garantie: { active: false, dureeMois: 24 } } }, null, null).garantie).toEqual({ active: false });
  });

  it("devis manuel (sans brouillon)", () => {
    const c = choixEnVigueur(null, null, null);
    expect(c).toMatchObject({ versements: null, garantie: null, recommandee: null, affichagePrixOptions: { enVigueur: "LES_DEUX" } });
  });
});

describe("choixMcp — ajout au projet (passe 22)", () => {
  it("lit projetId (texte) et nouveauProjet (true seulement)", async () => {
    const { choixMcp } = await import("./choix-soumission");
    expect(choixMcp({ projetId: "p1" })).toMatchObject({ projetId: "p1", nouveauProjet: null });
    expect(choixMcp({ projetId: 3, nouveauProjet: "oui" })).toMatchObject({ projetId: null, nouveauProjet: null });
    expect(choixMcp({ nouveauProjet: true })).toMatchObject({ projetId: null, nouveauProjet: true });
  });
});
