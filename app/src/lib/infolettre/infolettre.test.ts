import { describe, expect, it } from "vitest";
import { prochainEnvoi, prochainePreparation, dateLongue } from "./temps";
import { salutation } from "./salutation";
import { controler, sujetsSemblables } from "./controles";
import { EDITIONS, MISES_EN_PAGE, rendreEdition, type ContenuInfolettre } from "./gabarit";
import { IDENTITE_OPERATRICE as R } from "@/lib/organisation/identites.test.data";

const heureQc = (d: Date) => new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", weekday: "long", hour: "numeric", hourCycle: "h23" }).format(d);

describe("calendrier", () => {
  it("prépare le dimanche 18 h et envoie le mardi 9 h, heure de Québec", () => {
    const samedi = new Date("2026-11-08T03:00:00Z"); // samedi 22 h à Québec
    expect(heureQc(prochainePreparation(samedi))).toBe("dimanche 18 h");
    expect(prochainePreparation(samedi).toISOString()).toBe("2026-11-08T23:00:00.000Z");
    expect(prochainEnvoi(prochainePreparation(samedi)).toISOString()).toBe("2026-11-10T14:00:00.000Z");
    expect(dateLongue(new Date("2026-11-10T14:00:00Z"))).toBe("10 novembre 2026");
  });
  it("change d'heure correctement (été)", () => {
    expect(prochainEnvoi(new Date("2026-06-01T12:00:00Z")).toISOString()).toBe("2026-06-02T13:00:00.000Z");
  });
  it("le dimanche 19 h, la prochaine préparation est la semaine suivante", () => {
    expect(prochainePreparation(new Date("2026-11-09T00:00:00Z")).toISOString()).toBe("2026-11-15T23:00:00.000Z");
  });
});

describe("salutation", () => {
  it("prénom pour une personne, « Bonjour, » pour une entreprise", () => {
    expect(salutation("Julie Gagnon")).toBe("Bonjour Julie,");
    expect(salutation("Marie-Eve Essai")).toBe("Bonjour Marie-Eve,");
    expect(salutation("Estimation Sinistre Québec")).toBe("Bonjour,");
    expect(salutation("Inspections Pro-Spections")).toBe("Bonjour,");
    expect(salutation("Plomberie Gagnon inc.")).toBe("Bonjour,");
    expect(salutation("gagnon")).toBe("Bonjour,");
  });
});

const exemple = (): ContenuInfolettre => ({
  numero: 1,
  envoiAt: "2026-11-10T14:00:00.000Z",
  dateTexte: "10 novembre 2026",
  clients: { sujet: "Une cuisine lumineuse et 3 choses avant le gel", preheader: "Le projet de la semaine et une tourtière.", intro: "Voici les nouvelles de la semaine." },
  partenaires: { sujet: "Ce qu'on a livré cette semaine", preheader: "Un projet et des nouvelles.", introReferencement: "Un petit mot de OPERATRICE.", introSousTraitants: "Les chantiers qui s'en viennent." },
  projet: { cle: "site:cuisine-1", titre: "Une cuisine lumineuse", texte: "Armoires refaites et nouvel îlot.", avant: "https://x/avant.jpg", apres: "https://x/apres.jpg", lien: "https://exemple-construction.ca" },
  conseil: { sujet: "préparer la maison au gel", titre: "Avant le gel", points: [{ titre: "Les gouttières.", texte: "Videz-les." }, { titre: "La pente.", texte: "Le sol doit s'éloigner de la maison." }] },
  recette: { slug: "tourtiere", titre: "Tourtière", texte: "Celle des premières neiges.", url: "https://exemple-construction.ca/recettes/tourtiere.html", image: "https://x/t.jpg" },
  referencement: { titre: "Un client pense rénover?", texte: "Envoyez-le-nous.", avantage: "Zéro travail pour vous." },
  sousTraitants: { titre: "Ce qui s'en vient", texte: "Des salles de bain au printemps." },
  nouvelle: { titre: "La saison chez OPERATRICE", texte: "On planifie le printemps." },
});
const H = { projets: [], recettes: [], sujetsConseil: [] };

describe("contrôles", () => {
  it("un bon numéro passe", () => {
    expect(controler(exemple(), H, { nomsInterdits: ["Julie Gagnon"] })).toEqual([]);
  });
  it("bloque prix, pourcentages, tiret long, noms de clients", () => {
    const c = exemple();
    c.projet.texte = "Un projet de 25 000 $ — fait en 3 semaines pour Julie Gagnon.";
    c.referencement.avantage = "Une commission de 5 % sur chaque contrat.";
    c.nouvelle.texte = "Rabais d'automne!";
    const p = controler(c, H, { nomsInterdits: ["Julie Gagnon"] }).join("\n");
    expect(p).toMatch(/texte projet : mentionne un prix/);
    expect(p).toMatch(/texte projet : tiret long/);
    expect(p).toMatch(/nom d'un client/);
    expect(p).toMatch(/avantage référencement : mentionne un prix/);
    expect(p).toMatch(/texte nouvelle : mentionne un prix/);
  });
  it("anti-répétition : projet, recette, sujet de conseil", () => {
    const p = controler(exemple(), { projets: ["site:cuisine-1"], recettes: ["tourtiere"], sujetsConseil: ["Préparer sa maison pour le gel"] }, { nomsInterdits: [] }).join("\n");
    expect(p).toMatch(/projet déjà paru/);
    expect(p).toMatch(/recette déjà parue/);
    expect(p).toMatch(/conseil trop proche/);
    expect(sujetsSemblables("entretien du pavé uni", "préparer la maison au gel")).toBe(false);
  });
});

describe("gabarits", () => {
  for (const mise of MISES_EN_PAGE) {
    for (const e of EDITIONS) {
      it(`${mise} / ${e} : rendu complet, jetons présents, aucun texte manquant`, () => {
        const html = rendreEdition(R, exemple(), e, "C.P. 123, Québec", mise);
        expect(html).toContain("{salut}");
        expect(html).toContain("{lien_desabonnement}");
        expect(html).toContain("C.P. 123, Québec");
        expect(rendreEdition(R, exemple(), e, "", mise)).not.toMatch(/inc\.\), /);
        expect(html).toContain("https://x/apres.jpg");
        expect(html).not.toMatch(/undefined|NaN|\[object/);
        if (e === "clients") expect(html).toContain("tourtiere.html");
        if (e === "referencement") expect(html).toContain("{lien_cta}");
        if (e === "soustraitants") expect(html).toContain("mailto:info@exemple-construction.ca");
        expect(html).toContain("Exemple Construction · 418 555-0100 · <a href=\"https://exemple-construction.ca\"");
        expect(html).toContain("Exemple Construction (1234-5678 Québec inc.)");
      });
    }
  }
  it("le texte de l'IA est échappé", () => {
    const c = exemple();
    c.projet.texte = "<script>alert(1)</script> **beau**";
    const html = rendreEdition(R, c, "clients", "x");
    expect(html).not.toContain("<script>alert");
    expect(html).toMatch(/<strong[^>]*>beau<\/strong>/);
  });
});

import { instrumenter } from "./suivi";
import { libelleLien } from "./stats";

describe("suivi des ouvertures et clics", () => {
  it("emballe les liens http(s), garde mailto et désabonnement, ajoute le pixel", () => {
    process.env.AUTH_SECRET = "s";
    const html = `<html><body><a href="https://exemple-construction.ca/recettes/tourtiere?a=1&amp;b=2">r</a><a href="mailto:info@exemple-construction.ca">m</a><a href="https://crm.example.com/infolettre/desabonner/client/x/y">d</a></body></html>`;
    const out = instrumenter(html, "dest1");
    expect(out).toContain("/api/public/infolettre/c/dest1/");
    expect(out).toContain(encodeURIComponent("https://exemple-construction.ca/recettes/tourtiere?a=1&b=2"));
    expect(out).toContain('href="mailto:info@exemple-construction.ca"');
    expect(out).toContain('href="https://crm.example.com/infolettre/desabonner/client/x/y"');
    expect(out).toMatch(/\/api\/public\/infolettre\/o\/dest1\/[0-9a-f]+".*<\/body>/);
  });
  it("libellés des liens", () => {
    expect(libelleLien("https://exemple-construction.ca/#soumission")).toBe("Demander une soumission");
    expect(libelleLien("https://crm.example.com/partenaire/referer/abc/def")).toBe("Référer un client");
    expect(libelleLien("https://exemple-construction.ca/recettes/pain-de-menage")).toBe("Recette : pain de menage");
  });
});
