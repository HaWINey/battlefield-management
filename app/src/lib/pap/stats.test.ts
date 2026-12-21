/** Plan 18 T3.4, T3.5, T2.11, T2.12, T-E — KPI, apparence des épingles, « Voir au rôle », regroupement (fonctions pures). */
import { describe, expect, it } from "vitest";
import { agreger, bornes, cleHeure, type CognageStat, type LeadStat } from "./stats";
import { apparence, distanceTexte, lienVoirAuRole, zoneValide } from "./portes";
import { pointsOuGroupes, regrouperSimple } from "./regroupement";
import { estImmobile } from "./equipe";
import { slugDe, slugValide } from "./vendeurs";
import { validerVille } from "./villes";
import { validerTerritoire } from "./territoires";
import { instantQuebec } from "@/lib/fuseau-quebec";

const t = (h: number, m = 0) => instantQuebec(2026, 11, 24, h, m);
const c = (porteId: string, vendeurId: string, h: number, statutType: string, aDistance = false): CognageStat => ({ porteId, vendeurId, faitLe: t(h), statutType, aDistance, lat: 46.85, lng: -71.25 });

describe("KPI du tableau de bord (T3.5)", () => {
  const cognages = [c("p1", "jo", 17, "TENTATIVE"), c("p1", "jo", 18, "REFUS"), c("p2", "jo", 18, "RDV"), c("p3", "lea", 10, "TENTATIVE", true), c("p4", "lea", 10, "LEAD")];
  const leads: LeadStat[] = [
    { id: "l1", vendeurId: "jo", creeLe: t(18), lat: 46.85, lng: -71.25, rdv: [{ statut: "COMPLETE" }], soumissionsEnvoyees: 1, ventes: [{ sousTotal: 10_000 }] },
    { id: "l2", vendeurId: "lea", creeLe: t(10), lat: 46.85, lng: -71.25, rdv: [{ statut: "NO_SHOW" }, { statut: "ANNULE" }], soumissionsEnvoyees: 0, ventes: [] },
  ];
  it("total : portes, contacts, RDV pour 100 portes, présence, revenu par porte, coût par RDV", () => {
    const [k] = agreger("total", cognages, leads, { heures: new Map([["total", 4]]), cout: new Map([["total", 180]]) });
    expect(k).toMatchObject({ portes: 4, cognages: 5, contacts: 3, rdv: 2, heures: 4, portesParHeure: 1, tauxContact: 0.6, rdvPour100Portes: 50, rdvFaits: 1, rdvAbsents: 1, presenceRdv: 0.5, soumissionsEnvoyees: 1, ventes: 1, montantVentes: 10_000, revenuParPorte: 2500, cout: 180, coutParRdv: 90, aDistance: 1 });
  });
  it("par vendeur et par heure (heure de Québec)", () => {
    const v = agreger("vendeur", cognages, leads, { libelle: (k) => k.toUpperCase() });
    expect(v.map((x) => [x.libelle, x.portes, x.rdv])).toEqual([["JO", 2, 1], ["LEA", 2, 1]]);
    expect(v[0].heures).toBeNull();
    const h = agreger("heure", cognages, []);
    expect(h.map((x) => [x.cle, x.cognages])).toEqual([["10", 2], ["17", 1], ["18", 2]]);
    expect(cleHeure(t(9, 59))).toBe("09");
  });
  it("bornes de période en heure de Québec (fin incluse)", () => {
    const b = bornes({ debut: "2026-11-24", fin: "2026-11-24" })!;
    expect(b.de.toISOString()).toBe("2026-11-24T05:00:00.000Z");
    expect(b.a.toISOString()).toBe("2026-11-25T05:00:00.000Z");
    expect(bornes({ debut: "2026-11-25", fin: "2026-11-24" })).toBeNull();
  });
});

describe("carte et fiche", () => {
  it("couleur : type de travaux si lead, sinon statut ; pictogramme toujours", () => {
    expect(apparence({ couleur: "#9ca3af", icone: "door-closed" }, null)).toEqual({ couleur: "#9ca3af", pictogramme: "door-closed" });
    expect(apparence({ couleur: "#15803d", icone: "calendar-check" }, { couleur: "#22c55e", icone: "shovel" })).toEqual({ couleur: "#22c55e", pictogramme: "calendar-check" });
    expect(apparence(null, null)).toEqual({ couleur: null, pictogramme: null });
  });
  it("zone : bornée à 0,25°", () => {
    expect(zoneValide({ minLat: 46.8, maxLat: 46.9, minLng: -71.3, maxLng: -71.2 })).toBe(true);
    expect(zoneValide({ minLat: 46, maxLat: 47, minLng: -71.3, maxLng: -71.2 })).toBe(false);
    expect(zoneValide({ minLat: 46.9, maxLat: 46.8, minLng: -71.3, maxLng: -71.2 })).toBe(false);
  });
  it("Voir au rôle : lien direct par matricule, sinon page de recherche et adresse à copier", () => {
    expect(lienVoirAuRole({ lienRole: "https://ville.qc.ca/role?m={matricule}", lienRoleDirect: true }, { matricule: "1234 56", adresse: "1 rue A" })).toEqual({ url: "https://ville.qc.ca/role?m=1234%2056", direct: true, adresseACopier: "1 rue A" });
    expect(lienVoirAuRole({ lienRole: "https://ville.qc.ca/role?m={matricule}", lienRoleDirect: true }, { matricule: null, adresse: "1 rue A" })).toEqual({ url: "https://ville.qc.ca/role", direct: false, adresseACopier: "1 rue A" });
    expect(lienVoirAuRole({ lienRole: "https://ville.qc.ca/recherche", lienRoleDirect: false }, { matricule: "x", adresse: "1 rue A" })?.direct).toBe(false);
    expect(lienVoirAuRole(null, { matricule: "x", adresse: "a" })).toBeNull();
  });
  it("« Près d'ici » : distance arrondie, jamais l'adresse", () => {
    expect(distanceTexte(40)).toBe("tout près d'ici");
    expect(distanceTexte(260)).toBe("à environ 300 m");
  });
  it("regroupement au-delà de 2 000 points", () => {
    const pts = Array.from({ length: 2500 }, (_, i) => ({ id: String(i), lat: 46.8 + (i % 50) * 0.001, lng: -71.2 + Math.floor(i / 50) * 0.001, donnees: {} }));
    const r = pointsOuGroupes(pts, 14);
    expect(r.regroupe).toBe(true);
    expect((r.points as { n: number }[]).reduce((s, g) => s + g.n, 0)).toBe(2500);
    expect(pointsOuGroupes(pts.slice(0, 10), 14).regroupe).toBe(false);
    expect(regrouperSimple([{ lat: 46.8, lng: -71.2 }, { lat: 46.8, lng: -71.2 }], 16)).toEqual([{ groupe: true, lat: 46.8, lng: -71.2, n: 2 }]);
  });
});

describe("équipe, vendeurs, villes, territoires", () => {
  const m = t(15);
  const p = (min: number, dLat = 0) => ({ at: new Date(m.getTime() - min * 60_000), lat: 46.85 + dLat, lng: -71.25 });
  it("immobile plus de 30 min (rayon 40 m)", () => {
    expect(estImmobile([p(35), p(20), p(5), p(0)], m)).toBe(true);
    expect(estImmobile([p(35), p(20, 0.001), p(0)], m)).toBe(false);
    expect(estImmobile([p(10), p(0)], m)).toBe(false);
  });
  it("slug public", () => {
    expect(slugDe("Jean-François Côté")).toBe("jean-francois-cote");
    expect(slugDe("Jo")).toBe("vendeur-jo");
    expect(slugValide("jean-francois-cote")).toBe(true);
    expect(slugValide("Jean")).toBe(false);
  });
  it("règles de ville validées", () => {
    expect(validerVille({ heureDebut: "09:00", heureFin: "20:00", jours: [1, 6] })).toBeNull();
    expect(validerVille({ heureDebut: "20:00", heureFin: "09:00" })).toMatch(/finir/);
    expect(validerVille({ jours: [7] })).toMatch(/Jours/);
    expect(validerVille({ lienRole: "http://x" })).toMatch(/https/);
  });
  it("territoire validé", () => {
    const poly = { type: "Polygon" as const, coordinates: [[[-71.3, 46.8], [-71.2, 46.8], [-71.2, 46.9], [-71.3, 46.8]]] };
    expect(validerTerritoire({ nom: "Charlesbourg 1", polygone: poly })).toBeNull();
    expect(validerTerritoire({ nom: "", polygone: poly })).toMatch(/Nom/);
    expect(validerTerritoire({ nom: "X", polygone: poly, couleur: "rouge" })).toMatch(/Couleur/);
  });
});
