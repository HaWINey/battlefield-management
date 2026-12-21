import { describe, expect, it } from "vitest";
import { ONGLETS, chercherOnglets, ongletsVisibles, trouverOnglet, type Onglet } from "./onglets";

const ids = (l: { id: string }[]) => l.map((o) => o.id);

describe("onglets de la fenêtre Réglages", () => {
  it("identifiants uniques, et « Mon compte » en premier", () => {
    expect(new Set(ids([...ONGLETS])).size).toBe(ONGLETS.length);
    expect(ONGLETS[0]!.id).toBe("compte");
  });

  it("tout le monde a « Mon compte » ; le terrain n'a que lui et « Pages du menu »", () => {
    expect(ids(ongletsVisibles({ role: "FIELD", operatrice: true }))).toEqual(["compte", "menu"]);
    expect(ids(ongletsVisibles({ role: "FIELD", operatrice: false }))).toEqual(["compte", "menu"]);
    for (const role of ["CHARGE_PROJET", "COMPTABLE", "VENDEUR_PAP"] as const) {
      expect(ids(ongletsVisibles({ role, operatrice: true }))).toEqual(["compte"]);
      expect(ids(ongletsVisibles({ role, operatrice: false }))).toEqual(["compte"]);
    }
  });

  it("le bureau voit son compte, les disponibilités, les projets et l'abonnement", () => {
    expect(ids(ongletsVisibles({ role: "OFFICE", operatrice: false }))).toEqual(["compte", "menu", "disponibilites", "projets", "abonnement"]);
  });

  it("ADMIN de Exemple : tout sauf Approbations IA et Avancé", () => {
    expect(ids(ongletsVisibles({ role: "ADMIN", operatrice: true }))).toEqual([
      "compte", "menu", "entreprise", "marque", "utilisateurs", "courriel", "disponibilites", "types-travaux", "projets", "integrations", "abonnement", "api", "journal", "porte-a-porte", "configurateur",
    ]);
  });

  it("ADMIN d'une autre entreprise : Approbations IA en plus, jamais Avancé", () => {
    const v = ids(ongletsVisibles({ role: "ADMIN", operatrice: false }));
    expect(v).toContain("approbations");
    expect(v).not.toContain("avance");
  });

  it("Avancé (Terminal) : SUPERADMIN de l'opératrice seulement", () => {
    expect(ids(ongletsVisibles({ role: "SUPERADMIN", operatrice: true }))).toEqual(ONGLETS.map((o) => o.id));
    expect(ids(ongletsVisibles({ role: "SUPERADMIN", operatrice: false }))).not.toContain("avance");
  });

  it("onglet lié à une fonction : masqué si la fonction n'est pas incluse (et sans lecture seule)", () => {
    const essai: Onglet[] = [
      { id: "compte", label: "Mon compte", icone: "compte", roles: ["ADMIN"], source: "/securite" },
      { id: "integrations", label: "X", icone: "integrations", roles: ["ADMIN"], fonction: "publications_sociales", source: "/x" },
      // crm garde ses données lisibles une fois désactivé : l'onglet reste.
      { id: "journal", label: "Y", icone: "journal", roles: ["ADMIN"], fonction: "crm", source: "/y" },
      // Fonction déduite de la page source (/site-web → site_web, sans lecture seule).
      { id: "marque", label: "Z", icone: "marque", roles: ["ADMIN"], source: "/site-web" },
    ];
    const tout = ongletsVisibles({ role: "ADMIN", operatrice: false }, essai);
    expect(ids(tout)).toEqual(["compte", "integrations", "journal", "marque"]);
    const sans = ongletsVisibles({ role: "ADMIN", operatrice: false, fonctions: { publications_sociales: false, crm: false, site_web: false } }, essai);
    expect(ids(sans)).toEqual(["compte", "journal"]);
    const avec = ongletsVisibles({ role: "ADMIN", operatrice: false, fonctions: { publications_sociales: true } }, essai);
    expect(ids(avec)).toEqual(ids(tout));
  });

  it("Porte-à-porte (plan 18) : ADMIN seulement, masqué si la fonction n'est pas incluse", () => {
    expect(ids(ongletsVisibles({ role: "OFFICE", operatrice: true }))).not.toContain("porte-a-porte");
    expect(ids(ongletsVisibles({ role: "VENDEUR_PAP", operatrice: true }))).toEqual(["compte"]);
    expect(ids(ongletsVisibles({ role: "ADMIN", operatrice: false, fonctions: { porte_a_porte: false } }))).not.toContain("porte-a-porte");
    expect(ids(ongletsVisibles({ role: "ADMIN", operatrice: false, fonctions: { porte_a_porte: true } }))).toContain("porte-a-porte");
  });

  it("trouverOnglet", () => {
    expect(trouverOnglet("journal")?.source).toBe("/admin/journal");
    expect(trouverOnglet("inconnu")).toBeUndefined();
  });

  it("L11-14 : recherche par libellé ou mot-clé, sans accents, parmi les onglets du rôle seulement", () => {
    const admin = ongletsVisibles({ role: "ADMIN", operatrice: true });
    expect(ids(chercherOnglets(admin, "heures"))).toEqual(["disponibilites"]);
    expect(ids(chercherOnglets(admin, "DISPONIBILITES"))).toEqual(["disponibilites"]);
    expect(ids(chercherOnglets(admin, "courriel"))[0]).toBe("courriel");
    expect(ids(chercherOnglets(admin, "menu"))[0]).toBe("menu");
    expect(ids(chercherOnglets(admin, "mot de passe"))).toEqual(["compte"]);
    expect(ids(chercherOnglets(admin, "logo"))).toEqual(["marque"]);
    expect(ids(chercherOnglets(admin, "tvq"))).toEqual(["entreprise"]);
    expect(ids(chercherOnglets(admin, "zzz"))).toEqual([]);
    expect(ids(chercherOnglets(admin, "  "))).toEqual(ids(admin));
    // Le terrain ne trouve jamais un onglet qu'il ne voit pas.
    expect(ids(chercherOnglets(ongletsVisibles({ role: "FIELD", operatrice: true }), "heures"))).toEqual([]);
    // « Avancé » (terminal) : pas pour un ADMIN, même en le cherchant.
    expect(ids(chercherOnglets(admin, "terminal"))).toEqual([]);
  });

  it("L11-14 : libellé avant mot-clé ; fonctionne aussi sur la forme envoyée au client (id, label, icone)", () => {
    const affiches = ONGLETS.map(({ id, label, icone }) => ({ id, label, icone }));
    const r = ids(chercherOnglets(affiches, "connexions"));
    expect(r).toContain("compte");
    expect(r).toContain("integrations");
    expect(ids(chercherOnglets(affiches, "journal"))[0]).toBe("journal");
  });

  it("L11-14 : chaque onglet a des mots-clés, sans doublon", () => {
    for (const o of ONGLETS) {
      expect(o.motsCles?.length, o.id).toBeGreaterThan(0);
      expect(new Set(o.motsCles).size, o.id).toBe(o.motsCles!.length);
    }
  });
});
