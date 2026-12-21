import { describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EtatVide } from "./etat-vide";

describe("L11-09 : état vide commun", () => {
  it("titre, phrase et action principale en lien", () => {
    const html = renderToStaticMarkup(h(EtatVide, { titre: "Aucune soumission", phrase: "Une soumission part d'une estimation.", action: { libelle: "Nouvelle soumission", href: "/estimations/nouvelle" } }));
    expect(html).toContain("data-etat-vide");
    expect(html).toContain("Aucune soumission");
    expect(html).toContain('href="/estimations/nouvelle"');
    expect(html).toContain("Nouvelle soumission");
  });
  it("action déjà faite (bouton) rendue telle quelle ; sans icône si icone=false", () => {
    const html = renderToStaticMarkup(h(EtatVide, { titre: "Rien", icone: false, action: h("button", { type: "button" }, "Tout afficher") }));
    expect(html).toContain("<button type=\"button\">Tout afficher</button>");
    expect(html).not.toContain("aria-hidden");
  });
});
