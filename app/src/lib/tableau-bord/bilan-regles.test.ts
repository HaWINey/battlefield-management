import { describe, expect, it } from "vitest";
import type { LeadSource, LeadStage } from "@prisma/client";
import { grouper } from "@/lib/doublons/detection";
import { calculerEntonnoir } from "@/lib/leads/historique-etapes";
import {
  bonusBudget, budgetEnDollars, genreMessage, incoherences, insightsEntonnoir, raisonBidon, scoreAContacter, scoreSoumission,
} from "./bilan-regles";

const MAINTENANT = new Date("2026-12-08T15:00:00Z");
const ilYa = (j: number) => new Date(MAINTENANT.getTime() - j * 86_400_000);

describe("leads bidon", () => {
  it("sollicitation détectée par l'IA ou écrite dans la description", () => {
    expect(raisonBidon({ titre: "Marc Gagnon", description: null, details: { sollicitation: true }, telephone: "4185551234" })).toMatch(/sollicitation/);
    expect(raisonBidon({ titre: "SEO Pro", description: "⚠ Probablement une sollicitation, pas une demande de travaux", details: null, telephone: null })).toMatch(/sollicitation/);
  });
  it("lead d'essai : <test lead: dummy data>, test, exemple", () => {
    expect(raisonBidon({ titre: "<test lead: dummy data for full_name>", description: null, details: null, telephone: null })).toMatch(/essai/);
    expect(raisonBidon({ titre: "Test Exemple", description: null, details: null, telephone: null })).toMatch(/essai/);
    expect(raisonBidon({ titre: "Jean EXEMPLE", description: null, details: null, telephone: null })).toMatch(/essai/);
  });
  it("téléphone de l'entreprise et nom vide", () => {
    expect(raisonBidon({ titre: "Jean", description: null, details: null, telephone: "(418) 555-0142", telephonesInternes: new Set(["4185550142"]) })).toMatch(/entreprise/);
    expect(raisonBidon({ titre: "4185551234", description: null, details: null, telephone: null })).toMatch(/vide/);
  });
  it("un vrai lead n'est pas bidon (Testard, Contestation…)", () => {
    expect(raisonBidon({ titre: "Amélie Testard", description: "Cuisine complète, budget 40 000 $", details: { budget: "40 000 $" }, telephone: "4185551234" })).toBeNull();
    expect(raisonBidon({ titre: "Julie Essai", description: null, details: null, telephone: "5815550000" })).toBeNull();
  });
});

describe("doublons (grouper réutilisé, nom + ville)", () => {
  it("deux fiches avec le même téléphone forment un groupe", () => {
    const g = grouper([
      { id: "a", nom: "Marie Roy Québec", telephone: "418-555-1234", courriel: null },
      { id: "b", nom: "M. Roy Lévis", telephone: "(418) 555 1234", courriel: null },
      { id: "c", nom: "Paul Côté Québec", telephone: "418-555-9999", courriel: null },
    ]);
    expect(g).toHaveLength(1);
    expect(g[0].fiches.map((f) => f.id).sort()).toEqual(["a", "b"]);
    expect(g[0].raison).toMatch(/téléphone/);
  });
  it("même nom dans deux villes : pas un doublon", () => {
    expect(grouper([
      { id: "a", nom: "Marie Roy Québec", telephone: null, courriel: null },
      { id: "b", nom: "Marie Roy Lévis", telephone: null, courriel: null },
    ])).toHaveLength(0);
  });
});

describe("incohérences d'étape", () => {
  const base = { rdvAt: null, telephone: "4185551234", joursDansEtape: 3, soumissionEnvoyee: false };
  it("lead à SOUMISSION sans soumission envoyée", () => {
    expect(incoherences({ ...base, stage: "SOUMISSION" }, MAINTENANT)).toContain("soumission_sans_envoi");
    expect(incoherences({ ...base, stage: "SOUMISSION", soumissionEnvoyee: true }, MAINTENANT)).toEqual([]);
  });
  it("RDV booké sans date, ou passé", () => {
    expect(incoherences({ ...base, stage: "RDV_BOOKE" }, MAINTENANT)).toEqual(["rdv_sans_date"]);
    expect(incoherences({ ...base, stage: "RDV_BOOKE", rdvAt: ilYa(2) }, MAINTENANT)).toEqual(["rdv_passe"]);
    expect(incoherences({ ...base, stage: "RDV_BOOKE", rdvAt: ilYa(-1) }, MAINTENANT)).toEqual([]);
  });
  it("à SOUMISSION depuis plus de 30 j sans téléphone", () => {
    expect(incoherences({ ...base, stage: "SOUMISSION", soumissionEnvoyee: true, telephone: null, joursDansEtape: 31 }, MAINTENANT)).toEqual(["soumission_sans_tel"]);
  });
});

describe("scores", () => {
  it("soumission ouverte 4 fois sans relance, 12 j : score élevé", () => {
    const s = scoreSoumission({ vues: 4, vueRecente: true, montant: 42_000, relancesFaites: 0, jours: 12 });
    // 12 + 5 + 6 (plafond) + 4 (0 relance, ≥ 7 j) = 27
    expect(s).toBe(27);
    expect(s).toBeGreaterThan(scoreSoumission({ vues: 0, vueRecente: false, montant: 15_000, relancesFaites: 3, jours: 4 }));
  });
  it("bonus de 14 j et plus", () => {
    expect(scoreSoumission({ vues: 0, vueRecente: false, montant: 0, relancesFaites: 3, jours: 14 })).toBe(3);
  });
  it("lead SoumissionRénovation non contacté depuis 8 j passe devant un lead web du même âge", () => {
    const achete = scoreAContacter({ jours: 8, achete: true, budget: budgetEnDollars("20 000 $ à 35 000 $") });
    const web = scoreAContacter({ jours: 8, achete: false, budget: null });
    expect(achete).toBe(8 + 10 + 8);
    expect(web).toBe(8);
  });
  it("bonus de budget", () => {
    expect(bonusBudget(null)).toBe(0);
    expect(bonusBudget(12_000)).toBe(2);
    expect(bonusBudget(25_000)).toBe(5);
    expect(bonusBudget(35_000)).toBe(8);
  });
});

describe("budget lu du texte", () => {
  it.each([
    ["35 000 $", 35_000],
    ["20-35k", 35_000],
    ["50k+", 50_000],
    ["moins de 20 000", 20_000],
    ["Entre 10 000$ et 15 000$", 15_000],
    ["", null],
    ["je ne sais pas", null],
  ])("%s → %s", (t, n) => expect(budgetEnDollars(t)).toBe(n));
});

describe("messages entrants", () => {
  it.each([
    ["Bonjour, je n'ai jamais reçu la soumission", "pas_recu"],
    ["Pas encore reçu, est-ce normal ?", "pas_recu"],
    ["Je dois annuler notre rendez-vous de jeudi", "annulation"],
    ["Est-ce qu'on peut reporter la visite ?", "annulation"],
    ["Merci, c'est parfait !", "autre"],
  ])("%s → %s", (t, g) => expect(genreMessage(t)).toBe(g));
});

describe("insights de l'entonnoir", () => {
  it("fuite au contact, source sans signature, meilleure source, raisons manquantes", () => {
    const leads = [
      ...Array.from({ length: 12 }, (_, i) => ({ id: `m${i}`, stage: (i < 4 ? "PERDU" : "NOUVEAU") as LeadStage, source: "PUBLICITE" as LeadSource, createdAt: ilYa(20), perduRaison: null, passages: [] })),
      ...Array.from({ length: 4 }, (_, i) => ({ id: `r${i}`, stage: (i < 3 ? "GAGNE" : "CONTACTE") as LeadStage, source: "REFERENCE" as LeadSource, createdAt: ilYa(20), perduRaison: null, passages: [] })),
    ];
    const t = insightsEntonnoir(calculerEntonnoir(leads)).map((i) => i.texte).join("\n");
    expect(t).toMatch(/jamais contactés/);
    expect(t).toMatch(/Publicité : 12 leads, .* 0 signé/);
    expect(t).toMatch(/Meilleure source : Référence, 3 signés sur 4/);
    expect(t).toMatch(/sans raison/);
  });
  it("aucun lead : aucun constat", () => {
    expect(insightsEntonnoir(calculerEntonnoir([]))).toEqual([]);
  });
});
