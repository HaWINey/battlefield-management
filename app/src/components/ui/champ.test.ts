import { describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Champ } from "./champ";
import { champsDesProblemes, decritPar, fusionnerErreurs, idsChamp, premierEnErreur, regles, toutes, verifierChamp, verifierTout } from "./champ-logique";

describe("L11-10 : erreurs sous le champ (logique)", () => {
  it("règles : requis, courriel facultatif, téléphone facultatif d'au moins 10 chiffres", () => {
    expect(regles.requis()("  ")).toBeTruthy();
    expect(regles.requis()("Bob")).toBeNull();
    expect(regles.courriel()("")).toBeNull();
    expect(regles.courriel()("a@b.ca")).toBeNull();
    expect(regles.courriel()("a@b")).toBeTruthy();
    expect(regles.telephone()("")).toBeNull();
    expect(regles.telephone()("418 555-1234")).toBeNull();
    expect(regles.telephone()("1 418 555-1234 poste 22")).toBeNull();
    expect(regles.telephone()("555-1234")).toBeTruthy();
    expect(toutes(regles.requis("vide"), regles.courriel("forme"))("")).toBe("vide");
  });
  it("vérifier un champ : ajoute puis retire l'erreur ; même objet si rien ne change", () => {
    const r = regles.requis("Le nom est requis.");
    const e1 = verifierChamp({}, r, "nom", "");
    expect(e1).toEqual({ nom: "Le nom est requis." });
    expect(verifierChamp(e1, r, "nom", "")).toBe(e1);
    expect(verifierChamp(e1, r, "nom", "Bob")).toEqual({});
    expect(verifierChamp({}, undefined, "autre", "")).toEqual({});
  });
  it("vérifier tout + premier champ fautif dans l'ordre des règles (focus à l'envoi)", () => {
    const R = { nom: regles.requis(), courriel: regles.courriel(), telephone: regles.telephone() };
    const fd = new Map<string, unknown>([["nom", "Bob"], ["courriel", "x@"], ["telephone", "123"]]);
    const e = verifierTout(R, (n) => fd.get(n));
    expect(Object.keys(e)).toEqual(["courriel", "telephone"]);
    expect(premierEnErreur(R, e)).toBe("courriel");
    expect(premierEnErreur(R, {})).toBeNull();
    expect(verifierTout({ f: regles.requis() }, () => null)).toEqual({ f: "Ce champ est requis." });
  });
  it("aria-describedby : aide puis erreur, en gardant un describedby existant", () => {
    expect(decritPar("c", {})).toBeUndefined();
    expect(decritPar("c", { erreur: true })).toBe("c-erreur");
    expect(decritPar("c", { erreur: true, aide: true, existant: "x" })).toBe("x c-aide c-erreur");
  });
});

describe("L11-10 : erreurs par champ venues du serveur", () => {
  it("champsDesProblemes : 1er message par champ, problèmes sans chemin ignorés", () => {
    expect(champsDesProblemes([
      { path: ["nom"], message: "Le nom est requis" },
      { path: ["nom"], message: "Trop court" },
      { path: ["email"], message: "Courriel invalide" },
      { path: [], message: "Global" },
      { path: ["contacts", 0, "tel"], message: "Tél." },
    ])).toEqual({ nom: "Le nom est requis", email: "Courriel invalide", contacts: "Tél." });
  });
  it("fusionnerErreurs : le serveur l'emporte, rien = inchangé (même objet)", () => {
    const avant = { nom: "local", phone: "x" };
    expect(fusionnerErreurs(avant, { nom: "serveur" })).toEqual({ nom: "serveur", phone: "x" });
    expect(fusionnerErreurs(avant, undefined)).toBe(avant);
    expect(fusionnerErreurs(avant, {})).toBe(avant);
  });
});

describe("L11-10 : <Champ> (rendu)", () => {
  it("libellé relié, erreur sous le champ reliée par aria-describedby, aria-invalid", () => {
    const html = renderToStaticMarkup(h(Champ, { id: "f-nom", libelle: "Nom", requis: true, erreur: "Le nom est requis.", children: h("input", { name: "nom", className: "base" }) }));
    expect(html).toContain('for="f-nom"');
    expect(html).toContain('id="f-nom"');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain(`aria-describedby="${idsChamp("f-nom").erreur}"`);
    expect(html).toContain(`id="${idsChamp("f-nom").erreur}"`);
    expect(html).toContain("Le nom est requis.");
    expect(html).toContain("border-destructive");
    expect(html).toContain('aria-required="true"');
  });
  it("sans erreur : rien d'ajouté au champ (rendu par défaut inchangé)", () => {
    const html = renderToStaticMarkup(h(Champ, { id: "f-ville", libelle: "Ville", children: h("input", { name: "ville", className: "base" }) }));
    expect(html).not.toContain("aria-invalid");
    expect(html).not.toContain("aria-describedby");
    expect(html).not.toContain("border-destructive");
    expect(html).toContain('class="base"');
  });
  it("texte d'aide relié", () => {
    const html = renderToStaticMarkup(h(Champ, { id: "t", libelle: "Téléphone", aide: "10 chiffres", children: h("input", { name: "t" }) }));
    expect(html).toContain('aria-describedby="t-aide"');
    expect(html).toContain('id="t-aide"');
  });
});
