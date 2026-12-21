import { describe, expect, it } from "vitest";
import {
  avisDeAccident, filtrerAccidentsVisibles, manquantsPourSoumettre, normaliserDonnees, peutLireAccident, peutModifierAccident,
  texteAvisAccident, whereAccidentsVisibles,
} from "./accident-regles";
import { normaliserReglagesUrgence } from "./accident-reglages";

const LIEN = "https://exemple.test/sante-securite/accidents/a1";

describe("avis de soumission d'un accident de véhicule", () => {
  const accident = {
    vehicle: { nom: "F-150 blanc", numeroUnite: "Exemple 01", plaque: "ABC 123" },
    blessesDetail: "Jean Tremblay : fracture du poignet gauche",
    description: "Reculé dans un poteau en sortant du chantier rue Principale",
    conducteurNom: "Jean Tremblay",
    dommages: "Pare-chocs arrière enfoncé",
  };

  it("contient le camion et le lien", () => {
    const t = avisDeAccident(accident, LIEN);
    expect(t).toContain("Exemple 01");
    expect(t).toContain(LIEN);
    expect(t).toMatch(/^Accident de véhicule déclaré \(camion /);
  });

  it("ne contient jamais le détail des blessures, la description, les dommages ni le nom du conducteur", () => {
    const t = avisDeAccident(accident, LIEN);
    for (const interdit of [accident.blessesDetail, accident.description, accident.dommages, "fracture", "poignet", "poteau", "Tremblay"]) {
      expect(t).not.toContain(interdit);
    }
  });

  it("camion inconnu : texte quand même lisible, aucun tiret long", () => {
    const t = texteAvisAccident(null, LIEN);
    expect(t).toContain("camion non précisé");
    expect(t).not.toContain("—");
  });
});

describe("un employé ne lit que ses propres rapports", () => {
  const mien = { creeParId: "u1", conducteurId: "u1" };
  const conduit = { creeParId: "u9", conducteurId: "u1" };
  const autre = { creeParId: "u2", conducteurId: "u2" };

  it("terrain : ses rapports (auteur ou conducteur), jamais celui d'un autre", () => {
    const u = { id: "u1", role: "FIELD" as const };
    expect(peutLireAccident(u, mien)).toBe(true);
    expect(peutLireAccident(u, conduit)).toBe(true);
    expect(peutLireAccident(u, autre)).toBe(false);
    expect(filtrerAccidentsVisibles(u, [mien, autre, conduit])).toEqual([mien, conduit]);
    expect(whereAccidentsVisibles(u)).toEqual({ OR: [{ creeParId: "u1" }, { conducteurId: "u1" }] });
  });

  it("rôles sans lien avec le rapport (chargé de projet, comptable) : refusés", () => {
    for (const role of ["CHARGE_PROJET", "COMPTABLE", "VENDEUR_PAP", "SOUS_TRAITANT"] as const) {
      expect(peutLireAccident({ id: "u1", role }, autre)).toBe(false);
    }
  });

  it("responsables (SUPERADMIN, ADMIN, OFFICE) : tout", () => {
    for (const role of ["SUPERADMIN", "ADMIN", "OFFICE"] as const) {
      expect(peutLireAccident({ id: "x", role }, autre)).toBe(true);
      expect(whereAccidentsVisibles({ id: "x", role })).toEqual({});
    }
  });

  it("modification : brouillon seulement, par son auteur ou un responsable", () => {
    const u = { id: "u1", role: "FIELD" as const };
    expect(peutModifierAccident(u, { ...mien, statut: "BROUILLON" })).toBe(true);
    expect(peutModifierAccident(u, { ...mien, statut: "SOUMIS" })).toBe(false);
    expect(peutModifierAccident(u, { ...autre, statut: "BROUILLON" })).toBe(false);
    expect(peutModifierAccident({ id: "x", role: "OFFICE" }, { ...autre, statut: "BROUILLON" })).toBe(true);
  });
});

describe("normalisation du brouillon", () => {
  it("types sûrs, champs inconnus ignorés, détail des blessés vidé si aucun blessé", () => {
    const d = normaliserDonnees({ lieu: "  Route 138  ", blesses: false, blessesDetail: "x", date: "2026-12-11", heure: "7:05", inconnu: 1, temoins: [{ nom: "A" }, {}], photos: [{ id: "d1", categorie: "PLAQUES" }, { id: "d1" }, { id: "d2", categorie: "?" }] });
    expect(d.lieu).toBe("Route 138");
    expect(d.blessesDetail).toBeNull();
    expect(d.heure).toBe("07:05");
    expect(d.temoins).toEqual([{ nom: "A", telephone: "" }]);
    expect(d.photos).toEqual([{ id: "d1", categorie: "PLAQUES" }, { id: "d2", categorie: "DOMMAGES" }]);
    expect("inconnu" in d).toBe(false);
  });

  it("soumission : date, lieu et description exigés", () => {
    expect(manquantsPourSoumettre(normaliserDonnees({}))).toEqual(["la date", "le lieu", "la description de l'accident"]);
    expect(manquantsPourSoumettre(normaliserDonnees({ date: "2026-12-11", lieu: "x", description: "y", blesses: true }))).toEqual(["le détail des blessés"]);
  });
});

describe("réglages d'urgence", () => {
  const actuels = { contactsUrgence: [], marcheRoute: [], marcheTravail: [], seuilDommagesCnesst: null, suiviCnesst: [{ cle: "attestation", libelle: "Attestation" }], liensCnesst: [] };

  it("seules les clés fournies changent ; téléphones validés ; 2 contacts au plus", () => {
    const r = normaliserReglagesUrgence({ contactsUrgence: [{ nom: "Bureau", telephone: "1 (418) 555-1234" }, { nom: "", telephone: "" }] }, actuels);
    expect(r).toEqual({ ok: true, partiel: { contactsUrgence: [{ nom: "Bureau", telephone: "418 555-1234" }] } });
    expect(normaliserReglagesUrgence({ contactsUrgence: [{ nom: "A", telephone: "123" }] }, actuels).ok).toBe(false);
    const trois = [1, 2, 3].map((i) => ({ nom: `C${i}`, telephone: "4185551234" }));
    expect(normaliserReglagesUrgence({ contactsUrgence: trois }, actuels).ok).toBe(false);
  });

  it("suivi CNESST : la clé existante est gardée quand le libellé change", () => {
    const r = normaliserReglagesUrgence({ suiviCnesst: [{ cle: "attestation", libelle: "Attestation médicale reçue" }, { libelle: "Nouvel élément" }] }, actuels);
    expect(r.ok && r.partiel.suiviCnesst).toEqual([{ cle: "attestation", libelle: "Attestation médicale reçue" }, { cle: "nouvel_element", libelle: "Nouvel élément" }]);
  });
});
