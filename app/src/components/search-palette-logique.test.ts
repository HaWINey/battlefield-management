import { describe, expect, it } from "vitest";
import { annonce, construireListe, deplacer, filtrerCommandes, messageVide, suiviRequetes, type Resultat } from "./search-palette-logique";

const cmd = (label: string, type = "Aller à"): Resultat => ({ type, label, href: `/${label}` });
const commandes = [cmd("Réglages"), cmd("Leads"), cmd("Soumission", "Créer"), cmd("Projets"), cmd("Clients"), cmd("Calendrier"), cmd("Comptabilité"), cmd("Équipe")];
const recents = [{ type: "Lead", label: "Cuisine Gagnon", href: "/leads/1" }];

describe("construireListe", () => {
  it("sans texte : récents puis commandes, chacun avec son en-tête", () => {
    const l = construireListe({ q: "", recents, commandes, fiches: [] });
    expect(l[0]).toMatchObject({ href: "/leads/1", groupe: "recents", entete: "Ouverts récemment" });
    expect(l[1]).toMatchObject({ groupe: "commandes", entete: "Aller à, créer" });
    expect(l).toHaveLength(1 + commandes.length);
  });
  it("commandes trouvées sans accents (« reglages »)", () => {
    expect(filtrerCommandes(commandes, "reglages").map((c) => c.label)).toEqual(["Réglages"]);
    expect(filtrerCommandes(commandes, "creer soum").map((c) => c.label)).toEqual(["Soumission"]);
  });
  it("avec texte : quelques commandes puis les fiches groupées par type, une en-tête par groupe", () => {
    const fiches: Resultat[] = [
      { type: "Lead", label: "A", href: "/leads/a", detail: "Nouveau · Québec" },
      { type: "Lead", label: "B", href: "/leads/b" },
      { type: "Client", label: "C", href: "/clients/c" },
      { type: "Soumission", label: "SOU-2026-0001", href: "/devis/d" },
    ];
    const l = construireListe({ q: "zz", recents, commandes, fiches });
    expect(l.map((e) => e.entete ?? "")).toEqual(["Leads", "", "Clients", "Soumissions"]);
    expect(l[0].detail).toBe("Nouveau · Québec");
    expect(l.every((e) => e.groupe === "fiches")).toBe(true);
  });
  it("au plus 6 commandes quand des fiches sont cherchées", () => {
    const beaucoup = Array.from({ length: 10 }, (_, i) => cmd(`Page ${i}`));
    expect(construireListe({ q: "page", recents: [], commandes: beaucoup, fiches: [] })).toHaveLength(6);
    expect(construireListe({ q: "p", recents: [], commandes: beaucoup, fiches: [] })).toHaveLength(10);
  });
});

describe("messages", () => {
  it("« Recherche… » pendant le chargement, jamais « Tapez au moins 2 caractères »", () => {
    expect(messageVide("tremblay", true)).toBe("Recherche…");
    expect(messageVide("t", false)).toBe("Tapez au moins 2 caractères pour chercher une fiche.");
    expect(messageVide("tremblay", false)).toBe("Aucun résultat.");
  });
  it("annonce du nombre de fiches", () => {
    expect(annonce("tr", false, 0)).toBe("Aucune fiche trouvée.");
    expect(annonce("tr", false, 1)).toBe("1 fiche trouvée.");
    expect(annonce("tr", false, 3)).toBe("3 fiches trouvées.");
    expect(annonce("t", false, 3)).toBe("");
  });
  it("flèches bornées à la liste", () => {
    expect(deplacer(0, -1, 5)).toBe(0);
    expect(deplacer(4, 1, 5)).toBe(4);
    expect(deplacer(2, 1, 5)).toBe(3);
    expect(deplacer(3, 1, 0)).toBe(0);
  });
});

describe("suiviRequetes", () => {
  it("une réponse lente arrivée après une plus récente est ignorée, et sa requête est annulée", () => {
    const s = suiviRequetes();
    const tre = s.demarrer();
    const tremblay = s.demarrer();
    expect(tre.signal.aborted).toBe(true);
    expect(s.estCourante(tre.jeton)).toBe(false);
    expect(s.estCourante(tremblay.jeton)).toBe(true);
  });
  it("annuler (texte changé, palette fermée) : plus aucune réponse en cours n'est affichée", () => {
    const s = suiviRequetes();
    const r = s.demarrer();
    s.annuler();
    expect(r.signal.aborted).toBe(true);
    expect(s.estCourante(r.jeton)).toBe(false);
  });
});
