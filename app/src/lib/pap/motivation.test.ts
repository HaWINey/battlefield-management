/** Plan 18 (docs/plan/18-porte-a-porte.md, phase 7, T3.7) — fonctions pures de la motivation et de la carte QR. */
import { describe, expect, it } from "vitest";
import {
  BADGES, badgesDe, bornesPeriode, classer, decalerJour, etatCompetition, progression, semaineParfaite, texteVictoire, validerCompetition,
  validerDemandeCarte, validerObjectif, valeurObjectif, type BilanVendeur, type ChiffresVendeur,
} from "./motivation";
import { lienCarte, lirePorteSignee, parametrePorte, signerPorte } from "./motivation-lien";
import { telephoneNanp } from "@/lib/securite/intake-site";
import { instantQuebec } from "@/lib/fuseau-quebec";
import { fonctionDeAction, fonctionDeApi, fonctionDePage } from "@/lib/acces/fonctions";
import { ecritureAnonymeRefusee } from "@/lib/securite/ecriture-anonyme";

const SECRET = "secret-de-test";

describe("périodes (heure de Québec)", () => {
  it("jour, semaine du lundi au dimanche, mois", () => {
    // Samedi 21 novembre 2026, 23 h 30 à Québec (= dimanche 04 h 30 UTC)
    const t = instantQuebec(2026, 11, 21, 23, 30);
    expect(bornesPeriode("JOUR", t)).toEqual({ debut: "2026-11-21", fin: "2026-11-21" });
    expect(bornesPeriode("SEMAINE", t)).toEqual({ debut: "2026-11-16", fin: "2026-11-22" });
    expect(bornesPeriode("MOIS", t)).toEqual({ debut: "2026-11-01", fin: "2026-11-30" });
    // Dimanche : encore la semaine commencée le lundi précédent
    expect(bornesPeriode("SEMAINE", instantQuebec(2026, 11, 22, 10))).toEqual({ debut: "2026-11-16", fin: "2026-11-22" });
    expect(bornesPeriode("MOIS", instantQuebec(2028, 2, 10, 12))).toEqual({ debut: "2028-02-01", fin: "2028-02-29" });
    expect(decalerJour("2026-12-31", 1)).toBe("2027-01-01");
  });
});

describe("classements", () => {
  const vendeurs = [{ id: "a", nom: "Alice" }, { id: "b", nom: "Bruno" }, { id: "c", nom: "Chloé" }];
  const chiffres = new Map<string, ChiffresVendeur>([["a", { portes: 40, contacts: 10, rdv: 2, ventes: 0 }], ["b", { portes: 40, contacts: 12, rdv: 1, ventes: 1 }]]);
  it("ex æquo au même rang, absents à 0", () => {
    const l = classer(vendeurs, chiffres, "PORTES");
    expect(l.map((x) => [x.nom, x.valeur, x.rang])).toEqual([["Alice", 40, 1], ["Bruno", 40, 1], ["Chloé", 0, 3]]);
    expect(classer(vendeurs, chiffres, "RDV").map((x) => x.vendeurId)).toEqual(["a", "b", "c"]);
  });
  it("objectif d'équipe = somme ; objectif d'un vendeur = le sien", () => {
    expect(valeurObjectif({ vendeurId: null, mesure: "CONTACTS" }, chiffres)).toBe(22);
    expect(valeurObjectif({ vendeurId: "c", mesure: "PORTES" }, chiffres)).toBe(0);
  });
});

describe("progression", () => {
  it("pourcentage plafonné, atteint, reste", () => {
    expect(progression(25, 50)).toEqual({ valeur: 25, cible: 50, pourcentage: 50, atteint: false, reste: 25 });
    expect(progression(60, 50)).toMatchObject({ pourcentage: 100, atteint: true, reste: 0 });
    expect(progression(49, 50).pourcentage).toBe(98);
    expect(progression(0, 0).atteint).toBe(true);
  });
  it("validation des objectifs et des compétitions", () => {
    expect(validerObjectif({ vendeurId: null, mesure: "RDV", periode: "JOUR", cible: 3 })).toBeNull();
    expect(validerObjectif({ mesure: "X", periode: "JOUR", cible: 3 })).toMatch(/Mesure/);
    expect(validerObjectif({ mesure: "RDV", periode: "JOUR", cible: 0 })).toMatch(/Cible/);
    expect(validerObjectif({ mesure: "RDV", periode: "JOUR", cible: 2.5 })).toMatch(/Cible/);
    expect(validerCompetition({ nom: "Défi", mesure: "VENTES", debut: "2026-11-01", fin: "2026-11-30" })).toBeNull();
    expect(validerCompetition({ nom: "Défi", mesure: "VENTES", debut: "2026-11-30", fin: "2026-11-01" })).toMatch(/précède/);
    expect(validerCompetition({ nom: "Défi", mesure: "VENTES", debut: "2026-01-01", fin: "2026-06-30" })).toMatch(/3 mois/);
    expect(validerCompetition({ nom: " ", mesure: "VENTES", debut: "2026-11-01", fin: "2026-11-02" })).toMatch(/Nom/);
    expect(etatCompetition({ debut: "2026-11-01", fin: "2026-11-30" }, "2026-11-30")).toBe("EN_COURS");
    expect(etatCompetition({ debut: "2026-11-01", fin: "2026-11-30" }, "2026-12-01")).toBe("TERMINEE");
    expect(etatCompetition({ debut: "2026-11-01", fin: "2026-11-30" }, "2026-10-31")).toBe("A_VENIR");
  });
});

describe("badges", () => {
  const vide: BilanVendeur = { portes: 0, contacts: 0, rdv: 0, ventes: 0, jours: [] };
  const codes = (b: BilanVendeur) => badgesDe(b).map((x) => x.code);
  it("aucun badge au départ ; seuils de portes, RDV et ventes", () => {
    expect(codes(vide)).toEqual([]);
    expect(codes({ ...vide, portes: 100 })).toEqual(["PREMIERE_PORTE", "PORTES_100"]);
    expect(codes({ ...vide, portes: 99 })).toEqual(["PREMIERE_PORTE"]);
    expect(codes({ ...vide, portes: 5, rdv: 10, ventes: 1 })).toEqual(["PREMIERE_PORTE", "PREMIER_RDV", "RDV_10", "PREMIERE_VENTE"]);
    expect(codes({ ...vide, portes: 50, jours: [{ jour: "2026-11-20", portes: 50, rdv: 3 }] })).toEqual(expect.arrayContaining(["JOURNEE_50", "TRIPLE_RDV"]));
    expect(new Set(BADGES.map((b) => b.code)).size).toBe(BADGES.length);
  });
  it("semaine parfaite : lundi au vendredi sur le terrain et au moins un RDV", () => {
    const semaine = ["2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20"].map((jour) => ({ jour, portes: 30, rdv: 0 }));
    expect(semaineParfaite(semaine)).toBe(false); // aucun RDV
    expect(semaineParfaite([...semaine.slice(0, 4), { jour: "2026-11-20", portes: 30, rdv: 1 }])).toBe(true);
    expect(semaineParfaite([...semaine.slice(0, 4), { jour: "2026-11-21", portes: 30, rdv: 1 }])).toBe(false); // samedi au lieu du vendredi
    // Dimanche avec un RDV : compte dans la semaine commencée le lundi 16
    expect(semaineParfaite([...semaine, { jour: "2026-11-22", portes: 0, rdv: 1 }])).toBe(true);
    // Deux semaines à cheval : pas parfaite
    expect(semaineParfaite([...semaine.slice(0, 3), { jour: "2026-11-23", portes: 30, rdv: 1 }, { jour: "2026-11-24", portes: 30, rdv: 1 }])).toBe(false);
  });
});

describe("fil des victoires", () => {
  it("prénom seulement, aucun montant", () => {
    expect(texteVictoire({ id: "1", type: "VENTE", vendeurId: "a", vendeur: "Jean-Philippe Tremblay", ville: "Lévis", le: "" })).toBe("Jean-Philippe a conclu une vente à Lévis");
    expect(texteVictoire({ id: "2", type: "RDV", vendeurId: "a", vendeur: "Alice", ville: null, le: "" })).toBe("Alice a décroché un RDV");
  });
});

describe("paramètre de porte signé (accroche-porte)", () => {
  it("aller-retour, signature fausse, autre secret, format invalide", () => {
    const p = parametrePorte("cmporte123", SECRET);
    expect(lirePorteSignee(p, SECRET)).toBe("cmporte123");
    expect(lirePorteSignee(p, "autre")).toBeNull();
    expect(lirePorteSignee(`cmporte124.${signerPorte("cmporte123", SECRET)}`, SECRET)).toBeNull();
    expect(lirePorteSignee("cmporte123", SECRET)).toBeNull();
    expect(lirePorteSignee(`../x.${"0".repeat(24)}`, SECRET)).toBeNull();
    expect(lirePorteSignee(p, null)).toBeNull();
    expect(lirePorteSignee(null, SECRET)).toBeNull();
  });
  it("lien de la carte", () => {
    expect(lienCarte("https://exemple.ca/", "jean-t", null, SECRET)).toBe("https://exemple.ca/v/jean-t");
    const l = new URL(lienCarte("https://exemple.ca", "jean-t", "cmporte123", SECRET));
    expect(lirePorteSignee(l.searchParams.get("p"), SECRET)).toBe("cmporte123");
  });
});

describe("formulaire « Je veux une estimation »", () => {
  const base = { nom: "Marie Roy", telephone: "418 555-0199", courriel: "", typeCode: "TERRASSEMENT", message: "Pavé uni", consentement: true, dureeMs: 9000 };
  it("pièges à robots : faux succès", () => {
    expect(validerDemandeCarte({ ...base, website: "http://spam" }, telephoneNanp).type).toBe("faux-succes");
    expect(validerDemandeCarte({ ...base, dureeMs: 800 }, telephoneNanp).type).toBe("faux-succes");
    expect(validerDemandeCarte({ ...base, dureeMs: undefined }, telephoneNanp).type).toBe("faux-succes");
  });
  it("champs et consentement Loi 25", () => {
    const ok = validerDemandeCarte(base, telephoneNanp);
    expect(ok).toEqual({ type: "ok", demande: { nom: "Marie Roy", telephone: "+14185550199", courriel: null, typeCode: "TERRASSEMENT", message: "Pavé uni" } });
    expect(validerDemandeCarte({ ...base, consentement: false }, telephoneNanp).type).toBe("refus");
    expect(validerDemandeCarte({ ...base, telephone: "123" }, telephoneNanp).type).toBe("refus");
    expect(validerDemandeCarte({ ...base, courriel: "pas-un-courriel" }, telephoneNanp).type).toBe("refus");
    expect(validerDemandeCarte({ ...base, typeCode: "INCONNU" }, telephoneNanp)).toMatchObject({ demande: { typeCode: "TERRASSEMENT" } });
  });
});

describe("accès : fonction porte_a_porte et page publique /v/", () => {
  it("pages, API et actions de la motivation sont couvertes par la fonction", () => {
    for (const p of ["/porte-a-porte/commissions", "/porte-a-porte/classements", "/porte-a-porte/tv"]) expect(fonctionDePage(p), p).toBe("porte_a_porte");
    for (const a of ["/api/pap/motivation/tableau", "/api/pap/motivation/ma-progression", "/api/pap/motivation/qr/jean", "/api/pap/motivation/photo/jean/x"]) expect(fonctionDeApi(a), a).toBe("porte_a_porte");
    for (const n of ["pap.motivation.enregistrerObjectif", "pap.motivation.supprimerCompetition"]) expect(fonctionDeAction(n), n).toBe("porte_a_porte");
  });
  it("/v/ accepte l'action publique sans session, pas les autres pages", () => {
    expect(ecritureAnonymeRefusee("POST", "/v/jean-tremblay")).toBe(false);
    expect(ecritureAnonymeRefusee("POST", "/vendeurs/x")).toBe(true);
  });
});
