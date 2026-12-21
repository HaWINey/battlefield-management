import { describe, expect, it } from "vitest";
import {
  construireEntonnoir,
  ecart,
  lirePeriode,
  rattacherSoumissions,
  sourceDePlateforme,
  sourceDuCanal,
  sourceDuLead,
  taux,
} from "./entonnoir";

describe("attribution", () => {
  it("la visite reliée gagne sur tout le reste", () => {
    expect(sourceDuLead({ source: "REFERENCE", canalSite: "Google Ads" })).toBe("Google Ads");
    expect(sourceDuLead({ source: "WEB", canalSite: "Google" })).toBe("Google (naturel)");
    expect(sourceDuLead({ source: "WEB", canalSite: "Direct" })).toBe("Site web (direct / autre site)");
  });
  it("Lead Ads Meta sans visite → pub Facebook/Instagram", () => {
    expect(sourceDuLead({ source: "PUBLICITE", metaLeadgen: true })).toBe("Facebook / Instagram (pub)");
  });
  it("sinon la source saisie, sans rien inventer", () => {
    expect(sourceDuLead({ source: "PUBLICITE" })).toBe("Publicité (plateforme inconnue)");
    expect(sourceDuLead({ source: "WEB" })).toBe("Site web (canal inconnu)");
    expect(sourceDuLead({ source: "TELEPHONE" })).toBe("Téléphone");
    expect(sourceDuLead({ source: "REFERENCE" })).toBe("Référence");
    expect(sourceDuLead({ source: "AUTRE" })).toBe("Non attribué");
    expect(sourceDuLead({ source: null })).toBe("Non attribué");
  });
  it("leads achetés, porte-à-porte et visualiseur à leur nom (L2A-35)", () => {
    expect(sourceDuLead({ source: "SOUMISSION_RENOVATION" })).toBe("SoumissionRénovation (achetés)");
    // Acheté ou porte-à-porte : source certaine, même avec une visite reliée.
    expect(sourceDuLead({ source: "SOUMISSION_RENOVATION", canalSite: "Google" })).toBe("SoumissionRénovation (achetés)");
    expect(sourceDuLead({ source: "PORTE_A_PORTE" })).toBe("Porte-à-porte");
    expect(sourceDuLead({ source: "PORTE_A_PORTE", canalSite: "Direct" })).toBe("Porte-à-porte");
    expect(sourceDuLead({ source: "VISUALISEUR_IA" })).toBe("Visualiseur IA");
    // Visualiseur venu d'une visite reliée : le canal de la visite (la pub qui l'a amené) l'emporte.
    expect(sourceDuLead({ source: "VISUALISEUR_IA", canalSite: "Google Ads" })).toBe("Google Ads");
  });
  it("canaux du site et plateformes pub", () => {
    expect(sourceDuCanal("IA (ChatGPT, Perplexity…)")).toBe("Autres moteurs & IA");
    expect(sourceDuCanal("Facebook / Instagram")).toBe("Facebook / Instagram (naturel)");
    expect(sourceDuCanal("inconnu")).toBe("Non attribué");
    expect(sourceDePlateforme("META")).toBe("Facebook / Instagram (pub)");
    expect(sourceDePlateforme("GOOGLE")).toBe("Google Ads");
  });
});

describe("rattacherSoumissions", () => {
  const j = (n: number) => new Date(Date.UTC(2026, 9, n));
  const leads = [
    { id: "a", clientId: "c1", creeLe: j(1), etape: "SOUMISSION" },
    { id: "b", clientId: "c1", creeLe: j(5), etape: "NOUVEAU" },
    { id: "c", clientId: null, creeLe: j(2), etape: "GAGNE" },
  ];
  it("par leadId d'abord, sinon 1re demande du client créée avant la soumission", () => {
    const r = rattacherSoumissions(leads, [
      { id: "q1", leadId: "b", clientId: "c1", creeLe: j(6), statut: "ENVOYE", sousTotal: 1000 },
      { id: "q2", leadId: null, clientId: "c1", creeLe: j(3), statut: "ACCEPTE", sousTotal: 5000 },
      { id: "q3", leadId: null, clientId: "c1", creeLe: j(7), statut: "BROUILLON", sousTotal: 9 },
    ]);
    expect(r.get("a")).toEqual({ soumise: true, signee: true, valeurSignee: 5000 });
    expect(r.get("b")).toEqual({ soumise: true, signee: false, valeurSignee: 0 });
  });
  it("un brouillon ne compte pas ; un lead GAGNÉ sans soumission compte comme soumis et signé", () => {
    const r = rattacherSoumissions(leads, [{ id: "q", leadId: "b", clientId: "c1", creeLe: j(6), statut: "BROUILLON", sousTotal: 1 }]);
    expect(r.get("b")).toEqual({ soumise: false, signee: false, valeurSignee: 0 });
    expect(r.get("c")).toEqual({ soumise: true, signee: true, valeurSignee: 0 });
  });
  it("soumission d'un client sans demande dans la période : ignorée", () => {
    const r = rattacherSoumissions(leads, [{ id: "q", leadId: null, clientId: "autre", creeLe: j(6), statut: "ACCEPTE", sousTotal: 1 }]);
    expect([...r.values()].reduce((a, x) => a + x.valeurSignee, 0)).toBe(0);
  });
});

describe("construireEntonnoir", () => {
  const e = construireEntonnoir({
    depenses: [
      { source: "Google Ads", montant: 300, clics: 120, impressions: 4000 },
      { source: "Google Ads", montant: 100, clics: 30, impressions: 1000 },
    ],
    visites: { "Google Ads": 100, "Google (naturel)": 50 },
    demandesDuSite: { "Google Ads": 3, "Google (naturel)": 1 },
    demandes: [
      { source: "Google Ads", soumise: true, signee: true, valeurSignee: 8000 },
      { source: "Google Ads", soumise: true, signee: false, valeurSignee: 0 },
      { source: "Google Ads", soumise: false, signee: false, valeurSignee: 0 },
      { source: "Google Ads", soumise: false, signee: false, valeurSignee: 0 },
      { source: "Référence", soumise: true, signee: true, valeurSignee: 12000 },
    ],
  });
  const g = e.lignes.find((l) => l.source === "Google Ads")!;
  it("additionne et calcule les taux par source", () => {
    expect(g).toMatchObject({ depense: 400, clics: 150, visites: 100, demandes: 4, soumissions: 2, contrats: 1, valeurSignee: 8000 });
    expect(g.conversionVisitePct).toBe(3);
    expect(g.soumissionPct).toBe(50);
    expect(g.signaturePct).toBe(50);
    expect(g.coutParDemande).toBe(100);
    expect(g.coutParContrat).toBe(400);
    expect(g.retour).toBe(20);
  });
  it("sans dépense : aucun coût ni retour inventé", () => {
    const r = e.lignes.find((l) => l.source === "Référence")!;
    expect(r.coutParDemande).toBeNull();
    expect(r.retour).toBeNull();
    expect(r.conversionVisitePct).toBeNull();
  });
  it("total = somme des sources, trié par demandes", () => {
    expect(e.lignes[0].source).toBe("Google Ads");
    expect(e.total).toMatchObject({ depense: 400, visites: 150, demandes: 5, soumissions: 3, contrats: 2, valeurSignee: 20000 });
    expect(e.total.conversionVisitePct).toBe(2.7);
    expect(e.total.coutParDemande).toBe(80);
  });
});

describe("utilitaires", () => {
  it("taux, écart, période", () => {
    expect(taux(1, 0)).toBeNull();
    expect(taux(1, 3)).toBe(33.3);
    expect(ecart(15, 10)).toBe(50);
    expect(ecart(5, 0)).toBeNull();
    expect(lirePeriode("365")).toBe(365);
    expect(lirePeriode("12")).toBe(30);
    expect(lirePeriode(undefined)).toBe(30);
  });
});
