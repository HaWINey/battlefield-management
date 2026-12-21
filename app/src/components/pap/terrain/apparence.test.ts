/** Plan 18 (T2.2, T2.4, T4.1, T5.1b) — fonctions pures de l'appli vendeur : couleurs, entrée de cognage, journée, textes. */
import { describe, expect, it } from "vitest";
import { BLOQUEE, NEUTRE, compter, type Compteurs, couleurAnnee, couleurEpingle, couleurValeur, entreeCognage, nouvelleSurcouche, statutsVendeur, STATUTS_REPLI, surcoucheActive } from "./apparence";
import { doitTelecharger, passeFiltreLocal, portesHorsLigne } from "./journee";
import { avisLoi25, AVIS_LOI25_REPLI, dateCourte, sectionsAideMemoire } from "./textes";

const faitLe = new Date("2026-11-21T20:00:00.000Z");

describe("entrée de cognage", () => {
  it("porte existante, adresse du RQA, porte ajoutée à la main", () => {
    expect(entreeCognage("cp1", "PAS_LA", { idClient: "u-12345678", faitLe })).toMatchObject({ porteId: "cp1", statutCode: "PAS_LA", faitLe: faitLe.toISOString() });
    expect(entreeCognage("ref:abc", "PAS_LA", { idClient: "u-12345678", faitLe })).toMatchObject({ adresseRefId: "abc" });
    const e = entreeCognage("nouvelle:1", "PAS_LA", { idClient: "u-12345678", faitLe, nouvellePorte: { adresse: " 12 rue X ", lat: 46.8, lng: -71.2 } });
    expect(e.nouvellePorte).toEqual({ adresse: "12 rue X", lat: 46.8, lng: -71.2 });
    expect(e.porteId).toBeUndefined();
  });
  it("note bornée à 140 et position arrondie", () => {
    const e = entreeCognage("cp1", "PAS_LA", { idClient: "u-12345678", faitLe, note: "x".repeat(200), position: { lat: 1, lng: 2, precisionM: 12.7 } });
    expect(e.note).toHaveLength(140);
    expect(e.precisionM).toBe(13);
  });
});

describe("couleurs des épingles", () => {
  it("neutre, bloquée, statut, type du lead, surcouche optimiste", () => {
    expect(couleurEpingle({}, "statut")).toBe(NEUTRE);
    expect(couleurEpingle({ bloquee: true, couleur: "#dc2626" }, "statut")).toBe(BLOQUEE);
    expect(couleurEpingle({ couleur: "#16a34a", categorie: { couleur: "#16a34a" }, statutCode: "RDV_PRIS" }, "statut")).toBe("#16a34a");
    const s = nouvelleSurcouche(STATUTS_REPLI[2], {}, Date.now());
    expect(couleurEpingle({}, "statut", s)).toBe("#dc2626");
    // Le serveur a rattrapé la surcouche : elle s'efface.
    expect(surcoucheActive(s, { statutCode: "PAS_INTERESSE", derniereVisite: new Date(s.at).toISOString() })).toBe(false);
  });
  it("par valeur et par année", () => {
    expect(couleurValeur(null)).toBe(NEUTRE);
    expect(couleurValeur(100_000)).not.toBe(couleurValeur(900_000));
    expect(couleurAnnee(2025, 2026)).not.toBe(couleurAnnee(1960, 2026));
  });
  it("statuts du vendeur : 3 gros boutons, sans les automatiques", () => {
    const { gros, autres } = statutsVendeur([...STATUTS_REPLI, { code: "VENDU", libelle: "Vendu", couleur: "#000", icone: null, type: "VENDU", grosBouton: false, ordre: 70 }]);
    expect(gros.map((s) => s.code)).toEqual(["PAS_LA", "PAS_INTERESSE", "REVENIR"]);
    expect(autres.some((s) => s.code === "VENDU")).toBe(false);
  });
  it("compteurs du quart : une porte comptée une fois", () => {
    let c: Compteurs = { quartId: "q", portes: 0, contacts: 0, rdv: 0, vues: [] };
    c = compter(c, "a", "TENTATIVE");
    c = compter(c, "a", "RDV");
    c = compter(c, "b", "REFUS");
    expect(c).toMatchObject({ portes: 2, contacts: 2, rdv: 1 });
  });
});

describe("journée hors ligne", () => {
  it("retéléchargée le matin (autre jour) ou après 6 h", () => {
    const m = new Date("2026-11-21T13:00:00.000Z");
    expect(doitTelecharger(null, m)).toBe(true);
    expect(doitTelecharger({ telechargeeLe: "2026-11-20T22:00:00.000Z" }, m)).toBe(true);
    expect(doitTelecharger({ telechargeeLe: "2026-11-21T12:00:00.000Z" }, m)).toBe(false);
    expect(doitTelecharger({ telechargeeLe: "2026-11-21T06:00:00.000Z" }, new Date("2026-11-21T20:00:00.000Z"))).toBe(true);
  });
  it("filtre de ciblage local et zone", () => {
    expect(passeFiltreLocal({ valeurTerrain: 200_000 }, { valeurTerrainMin: 150_000 })).toBe(true);
    expect(passeFiltreLocal({}, { valeurTerrainMin: 150_000 })).toBe(false);
    expect(passeFiltreLocal({ dateInscription: "2025-05-01" }, { achatDepuis: "2024-11-21" })).toBe(true);
    const j = { portes: [{ id: "a", lat: 46.85, lng: -71.25, donnees: {} }, { id: "b", lat: 47.5, lng: -71.25, donnees: {} }] } as never;
    expect(portesHorsLigne(j, { minLat: 46.8, maxLat: 46.9, minLng: -71.3, maxLng: -71.2 }, {}).map((p) => (p as { id: string }).id)).toEqual(["a"]);
  });
});

describe("textes", () => {
  it("avis Loi 25 tiré de l'aide-mémoire, sinon repli", () => {
    const t = "OUVERTURE (honnête)\nBonjour\n\nAVIS LOI 25 (à lire)\n« On garde votre nom. »";
    expect(sectionsAideMemoire(t).map((s) => s.titre)).toEqual(["OUVERTURE (honnête)", "AVIS LOI 25 (à lire)"]);
    expect(avisLoi25(t)).toBe("« On garde votre nom. »");
    expect(avisLoi25("")).toBe(AVIS_LOI25_REPLI);
  });
  it("date courte à l'heure de Québec", () => {
    expect(dateCourte("2026-11-12T23:10:00.000Z")).toBe("12 nov. 18 h 10");
  });
});
