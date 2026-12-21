// Plan 18 (porte-à-porte), chantier A, T1.3 : tests de la lecture du RQA.
import { describe, expect, it } from "vitest";
import { adresseModifiee, cleAdresse, composerNumero, controleVolume, formaterCodePostal, idBatimentProvisoire, lireLigneRqa, normaliserMatricule, type LigneRqa } from "./rqa";

const ligne = (p: Partial<LigneRqa> = {}): LigneRqa => ({
  identifiant_unique_adresse: "4a28c57e468f4e4591dbd58d312aaad5", date_fin: "", numero_municipal: "21", numero_municipal_suffixe: "",
  numero_unite: "", code_postal: "G6V3E0", odonyme_recompose_normal: "Rue Etchemin", etat: "Certifiée", categorie: "RESI",
  nombre_unite: "1", matricule_unite_evaluation: "617210236500000000", code_municipalite: "25213", nom_municipalite: "Lévis",
  longitude: "-71.071110596004715", latitude: "46.686789687961053", ...p,
});

describe("lireLigneRqa", () => {
  it("retient une adresse résidentielle du territoire", () => {
    const a = lireLigneRqa(ligne(), "2026-11-21");
    expect(a).toMatchObject({ id: "4a28c57e468f4e4591dbd58d312aaad5", numero: "21", rue: "Rue Etchemin", ville: "Lévis", codePostal: "G6V 3E0", categorie: "RESI", nbUnites: 1, matricule: "617210236500000000", idBatiment: "M:6172102365", lat: 46.6867897, lng: -71.0711106 });
  });
  it("rejette hors territoire, catégories non résidentielles, retirées et non certifiées", () => {
    expect(lireLigneRqa(ligne({ code_municipalite: "19068" }))).toBe("hors-territoire");
    expect(lireLigneRqa(ligne({ categorie: "AGRI" }))).toBe("categorie");
    expect(lireLigneRqa(ligne({ categorie: "REIN" }))).toBe("categorie");
    expect(lireLigneRqa(ligne({ etat: "Détruite" }))).toBe("retiree");
    expect(lireLigneRqa(ligne({ date_fin: "20250930221616" }), "2026-11-21")).toBe("retiree");
    expect(lireLigneRqa(ligne({ date_fin: "2027-01-01 00:00:00" }), "2026-11-21")).not.toBe("retiree");
    expect(lireLigneRqa(ligne({ etat: "Non certifiée" }))).toBe("non-certifiee");
    expect(lireLigneRqa(ligne({ latitude: "" }))).toBe("incomplete");
  });
  it("mixte : commerce avec logements retenu, commerce seul rejeté ; villégiature et sans correspondance retenues", () => {
    expect(typeof lireLigneRqa(ligne({ categorie: "COMM", nombre_unite: "4" }))).toBe("object");
    expect(lireLigneRqa(ligne({ categorie: "COMM", nombre_unite: "1" }))).toBe("categorie");
    expect(typeof lireLigneRqa(ligne({ categorie: "VILL" }))).toBe("object");
    expect(typeof lireLigneRqa(ligne({ categorie: "SACO", matricule_unite_evaluation: "" }))).toBe("object");
  });
  it("logement sans matricule : bâtiment par l'adresse", () => {
    const a = lireLigneRqa(ligne({ matricule_unite_evaluation: "", numero_unite: "3" }));
    expect(a).toMatchObject({ unite: "3", matricule: null, idBatiment: "A:25213|RUE ETCHEMIN|21" });
  });
});

describe("petites règles", () => {
  it("matricule : 18 chiffres seulement", () => {
    expect(normaliserMatricule("617210236500000000")).toBe("617210236500000000");
    expect(normaliserMatricule("1234567")).toBeNull();
    expect(normaliserMatricule("")).toBeNull();
  });
  it("numéro avec suffixe", () => {
    expect(composerNumero("120", "a")).toBe("120A");
    expect(composerNumero("688", "1/2")).toBe("688 1/2");
    expect(composerNumero(" 12 ", "")).toBe("12");
  });
  it("code postal", () => {
    expect(formaterCodePostal("g1v3e0")).toBe("G1V 3E0");
    expect(formaterCodePostal("")).toBeNull();
  });
  it("clé d'adresse insensible aux accents et à la casse", () => {
    expect(cleAdresse("12", "Rue de l'Église", "23027")).toBe(cleAdresse("12", "rue de l’eglise", "23027"));
    expect(idBatimentProvisoire("558676657200050005", "8077", "Rue X", "25213")).toBe("M:5586766572");
  });
  it("modification détectée seulement sur les champs du RQA", () => {
    const a = lireLigneRqa(ligne()) as Exclude<ReturnType<typeof lireLigneRqa>, string>;
    const { idBatiment: _b, ...anc } = a;
    expect(adresseModifiee(a, anc)).toBe(false);
    expect(adresseModifiee({ ...a, idBatiment: "autre" }, anc)).toBe(false);
    expect(adresseModifiee({ ...a, lat: a.lat + 1e-8 }, anc)).toBe(false);
    expect(adresseModifiee({ ...a, lat: a.lat + 1e-5 }, anc)).toBe(true);
    expect(adresseModifiee({ ...a, codePostal: null }, anc)).toBe(true);
  });
});

describe("controleVolume", () => {
  it("accepte ±5 %, refuse au-delà, accepte le premier import", () => {
    expect(controleVolume(105, 100).ok).toBe(true);
    expect(controleVolume(94, 100).ok).toBe(false);
    expect(controleVolume(106, 100)).toMatchObject({ ok: false });
    expect(controleVolume(466218, null)).toEqual({ ok: true, ecart: null });
    expect(controleVolume(0, null).ok).toBe(false);
  });
});
