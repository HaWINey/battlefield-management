import { describe, expect, it } from "vitest";
import {
  chantierProche, conditionsSuggerees, etatCondition, normaliserCondition, projetExterieur, resumerConditions, type ConditionPure,
} from "./conditions-debut";

const AUJ = "2026-12-20";
const infoEx = (o: Partial<ConditionPure> = {}): ConditionPure => ({ type: "INFO_EXCAVATION", statut: "OBTENUE", numero: "A-123", valideJusquau: "2027-01-30", ...o });

describe("etatCondition", () => {
  it("non requise, à faire, demandée", () => {
    expect(etatCondition(infoEx({ statut: "NON_REQUISE" }), AUJ)).toBe("non_requise");
    expect(etatCondition(infoEx({ statut: "A_FAIRE" }), AUJ)).toBe("a_faire");
    expect(etatCondition(infoEx({ statut: "DEMANDEE" }), AUJ)).toBe("a_faire");
  });
  it("échue, expire bientôt (5 jours), valide", () => {
    expect(etatCondition(infoEx({ valideJusquau: "2026-12-19" }), AUJ)).toBe("echue");
    expect(etatCondition(infoEx({ valideJusquau: AUJ }), AUJ)).toBe("expire_bientot");
    expect(etatCondition(infoEx({ valideJusquau: "2026-12-25" }), AUJ)).toBe("expire_bientot");
    expect(etatCondition(infoEx({ valideJusquau: "2026-12-26" }), AUJ)).toBe("ok");
  });
  it("obtenue sans numéro : à noter (sauf AUTRE)", () => {
    expect(etatCondition(infoEx({ numero: null }), AUJ)).toBe("sans_numero");
    expect(etatCondition({ type: "AUTRE", libelle: "Voisin avisé", statut: "OBTENUE" }, AUJ)).toBe("ok");
  });
});

describe("resumerConditions", () => {
  const projet = (o: Partial<{ status: string; dateDebut: string | null; dateFin: string | null }> = {}) => ({ status: "PLANIFIE", dateDebut: "2027-02-15", dateFin: "2027-02-20", ...o });

  it("rien à dire sans condition, ni pour un projet terminé ou annulé", () => {
    expect(resumerConditions([], projet(), AUJ).niveau).toBe("aucun");
    expect(resumerConditions([infoEx({ statut: "A_FAIRE" })], projet({ status: "TERMINE" }), AUJ).niveau).toBe("aucun");
    expect(resumerConditions([infoEx({ statut: "A_FAIRE" })], projet({ status: "ANNULE" }), AUJ).alertes).toEqual([]);
  });
  it("manquante : attention si le début est loin, alerte s'il est proche ou si le chantier est en cours", () => {
    const c = [infoEx({ statut: "A_FAIRE" })];
    expect(resumerConditions(c, projet(), AUJ).niveau).toBe("attention");
    expect(resumerConditions(c, projet(), AUJ).alertes).toEqual([]);
    const proche = resumerConditions(c, projet({ dateDebut: "2026-12-27" }), AUJ);
    expect(proche.niveau).toBe("alerte");
    expect(proche.alertes).toEqual(["Info-Excavation : à obtenir"]);
    expect(resumerConditions(c, projet({ status: "EN_COURS", dateDebut: null }), AUJ).niveau).toBe("alerte");
  });
  it("échue pendant le chantier = alerte ; validité qui finit avant la fin prévue = attention", () => {
    expect(resumerConditions([infoEx({ valideJusquau: "2026-12-01" })], projet({ status: "EN_COURS" }), AUJ).alertes).toEqual(["Info-Excavation : validité échue le 2026-12-01"]);
    const r = resumerConditions([infoEx({ valideJusquau: "2027-02-17" })], projet(), AUJ);
    expect(r.niveau).toBe("attention");
    expect(r.lignes[0].texte).toContain("fin prévue le 2027-02-20");
  });
  it("tout réglé = ok (non requise comprise)", () => {
    const r = resumerConditions([infoEx(), { type: "PERMIS", statut: "NON_REQUISE" }], projet({ dateDebut: "2026-12-22", dateFin: "2026-12-24" }), AUJ);
    expect(r.niveau).toBe("ok");
    expect(r.lignes[0].texte).toBe("Info-Excavation : n° A-123, valide jusqu'au 2027-01-30");
  });
  it("chantierProche : 7 jours ou moins", () => {
    expect(chantierProche({ status: "PLANIFIE", dateDebut: "2026-12-27", dateFin: null }, AUJ)).toBe(true);
    expect(chantierProche({ status: "PLANIFIE", dateDebut: "2026-12-28", dateFin: null }, AUJ)).toBe(false);
    expect(chantierProche({ status: "PLANIFIE", dateDebut: null, dateFin: null }, AUJ)).toBe(false);
  });
});

describe("suggestions", () => {
  it("projet extérieur : secteur ou soumission EXTERIEUR", () => {
    expect(projetExterieur({ secteur: "EXCAVATION" })).toBe(true);
    expect(projetExterieur({ secteur: "CONSTRUCTION", typesSoumission: ["RENOVATION_INTERIEURE", "EXTERIEUR"] })).toBe(true);
    expect(projetExterieur({ secteur: null, typesSoumission: [null, "RENOVATION_INTERIEURE"] })).toBe(false);
  });
  it("seulement les conditions habituelles absentes", () => {
    expect(conditionsSuggerees(true, [])).toEqual(["INFO_EXCAVATION", "PERMIS"]);
    expect(conditionsSuggerees(true, ["PERMIS"])).toEqual(["INFO_EXCAVATION"]);
    expect(conditionsSuggerees(false, [])).toEqual(["PERMIS"]);
    expect(conditionsSuggerees(false, ["PERMIS"])).toEqual([]);
  });
});

describe("normaliserCondition", () => {
  it("refuse un type, un statut ou une date invalides ; AUTRE exige un nom", () => {
    expect(normaliserCondition({ type: "X" }).ok).toBe(false);
    expect(normaliserCondition({ type: "PERMIS", statut: "PEUT_ETRE" }).ok).toBe(false);
    expect(normaliserCondition({ type: "PERMIS", valideJusquau: "2026-02-30" }).ok).toBe(false);
    expect(normaliserCondition({ type: "AUTRE" }).ok).toBe(false);
  });
  it("nettoie et garde les champs de la base ; null ou vide efface", () => {
    const n = normaliserCondition({ type: "INFO_EXCAVATION", numero: "  A-1 ", valideJusquau: "2027-01-10" });
    expect(n).toEqual({ ok: true, c: expect.objectContaining({ statut: "A_FAIRE", numero: "A-1", valideJusquau: "2027-01-10", obtenueLe: null }) });
    if (!n.ok) return;
    const m = normaliserCondition({ statut: "OBTENUE", numero: "" }, n.c);
    expect(m).toEqual({ ok: true, c: expect.objectContaining({ type: "INFO_EXCAVATION", statut: "OBTENUE", numero: null, valideJusquau: "2027-01-10" }) });
  });
});
