import { describe, expect, it } from "vitest";
import { couleursDominantes, fusionnerProposition, indicesDepuisHtml, lirePropositionIa } from "./extraction";

const ok = { couleurs: [{ hex: "#225588", role: "primaire", nom: "Bleu" }, { hex: "F2A900", role: "accent", nom: null }], polices: { titres: "Inter", texte: "Garamond Pro" }, ton: "Direct.", signature: "Toto", remarques: null };

describe("réponse de l'IA (JSON strict, zod)", () => {
  it("valide : hex normalisés", () => {
    const r = lirePropositionIa("Voici :\n" + JSON.stringify(ok));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.valeur.couleurs.map((c) => c.hex)).toEqual(["#225588", "#f2a900"]);
  });
  it("refus : champ inconnu, couleur invalide, rôle inconnu, pas de JSON", () => {
    expect(lirePropositionIa(JSON.stringify({ ...ok, script: "x" })).ok).toBe(false);
    expect(lirePropositionIa(JSON.stringify({ ...ok, couleurs: [{ hex: "bleu", role: "primaire" }] })).ok).toBe(false);
    expect(lirePropositionIa(JSON.stringify({ ...ok, couleurs: [{ hex: "#000000", role: "logo" }] })).ok).toBe(false);
    expect(lirePropositionIa("aucune idée").ok).toBe(false);
  });
});

describe("couleurs dominantes d'un logo (calculées par code)", () => {
  it("transparent ignoré, blanc mis en dernier, groupes voisins fusionnés", () => {
    const px: number[] = [];
    for (let i = 0; i < 600; i++) px.push(0x22, 0x55, 0x88, 255);
    for (let i = 0; i < 50; i++) px.push(0x24, 0x56, 0x8a, 255);
    for (let i = 0; i < 300; i++) px.push(0xf2, 0xa9, 0x00, 255);
    for (let i = 0; i < 900; i++) px.push(255, 255, 255, 255);
    for (let i = 0; i < 5000; i++) px.push(10, 200, 10, 0);
    const c = couleursDominantes(Uint8Array.from(px), 4);
    expect(c.map((x) => x.hex)).toEqual(["#225588", "#f2a900", "#ffffff"]);
    expect(c[0].part).toBeCloseTo(650 / 1850, 2);
  });
});

describe("indices d'un site", () => {
  const html = `<html><head><title>Toitures Test</title><meta name="theme-color" content="#225588">
    <link rel="stylesheet" href="/css/site.css"><link href="https://fonts.googleapis.com/css2?family=Open+Sans:wght@400" rel="stylesheet">
    <link rel="icon" href="/favicon.png"><style>h1{font-family:"Inter",sans-serif;color:#225588} a{color:#225588}</style></head>
    <body><img class="logo" src="/img/logo.svg" alt="Logo"></body></html>`;
  it("couleurs fréquentes, polices de la liste, logos et feuilles en adresses absolues", () => {
    const i = indicesDepuisHtml(html, ["body{color:rgb(34, 85, 136)}"], "https://toitures-test.ca/accueil");
    expect(i.titre).toBe("Toitures Test");
    expect(i.themeColor).toBe("#225588");
    expect(i.couleurs[0]).toEqual({ hex: "#225588", n: 4 });
    expect(i.polices.sort()).toEqual(["Inter", "Open Sans"]);
    expect(i.logos).toEqual(["https://toitures-test.ca/img/logo.svg", "https://toitures-test.ca/favicon.png"]);
    expect(i.feuilles).toEqual(["https://toitures-test.ca/css/site.css"]);
  });
});

describe("proposition fusionnée", () => {
  it("IA d'abord ; police hors liste signalée ; écart avec le logo signalé", () => {
    const r = lirePropositionIa(JSON.stringify(ok));
    if (!r.ok) throw new Error("x");
    const p = fusionnerProposition(r.valeur, [{ hex: "#d04c6c", part: 0.6 }], null);
    expect(p.couleurPrimaire).toBe("#225588");
    expect(p.couleurAccent).toBe("#f2a900");
    expect(p.policeTitres).toBe("Inter");
    expect(p.policesRefusees).toEqual(["Garamond Pro"]);
    expect(p.ecartLogo).toBe(true);
    expect(p.signatureCourriel).toBe("Toto");
  });
  it("sans IA : couleur du logo, puis du site", () => {
    expect(fusionnerProposition(null, [{ hex: "#ffffff", part: 0.7 }, { hex: "#225588", part: 0.3 }], null).couleurPrimaire).toBe("#225588");
    expect(fusionnerProposition(null, [], { titre: null, themeColor: null, couleurs: [{ hex: "#163a5f", n: 3 }], polices: ["Inter"], logos: [], feuilles: [] }).couleurPrimaire).toBe("#163a5f");
  });
});
