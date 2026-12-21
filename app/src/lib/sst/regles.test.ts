/**
 * Registre de santé-sécurité (étape d) : règles pures — accès aux données de santé, entrée signée figée, notifications
 * sans détail, accident grave.
 */
import { describe, expect, it } from "vitest";
import { CAS_GRAVES, estAccidentGrave, libelleDommages, messageNotificationSst, peutLire, peutModifier, correctifEnRetard, lireSuivi } from "./regles";

const travailleur = { id: "u-trav", role: "FIELD" as const };
const autre = { id: "u-autre", role: "FIELD" as const };
const entree = { travailleurUserId: "u-trav", creeParId: "u-chef" };

describe("peutLire : données de santé", () => {
  it("travailleur : ses entrées seulement (travailleur ou auteur)", () => {
    expect(peutLire(travailleur, entree)).toBe(true);
    expect(peutLire({ id: "u-chef", role: "FIELD" }, entree)).toBe(true);
    expect(peutLire(travailleur, { travailleurUserId: "u-x", creeParId: "u-y" })).toBe(false);
  });
  it("responsables (SUPERADMIN, ADMIN, OFFICE) : tout", () => {
    for (const role of ["SUPERADMIN", "ADMIN", "OFFICE"] as const) expect(peutLire({ id: "r", role }, { travailleurUserId: "u-x", creeParId: "u-y" })).toBe(true);
  });
  it("autre : rien (collègue, chargé de projet, comptable, sous-traitant, vendeur)", () => {
    expect(peutLire(autre, entree)).toBe(false);
    for (const role of ["CHARGE_PROJET", "COMPTABLE", "SOUS_TRAITANT", "VENDEUR_PAP"] as const) expect(peutLire({ id: "z", role }, entree)).toBe(false);
  });
  it("entrée sans compte de travailleur ni auteur : responsables seulement", () => {
    expect(peutLire(travailleur, { travailleurUserId: null, creeParId: null })).toBe(false);
  });
  it("sous-traitant ou vendeur jamais, même s'il est nommé", () => {
    expect(peutLire({ id: "u-trav", role: "SOUS_TRAITANT" }, entree)).toBe(false);
    expect(peutLire({ id: "u-trav", role: "VENDEUR_PAP" }, entree)).toBe(false);
  });
});

describe("peutModifier : entrée signée non modifiable", () => {
  it("non signée : modifiable", () => expect(peutModifier({ signedAt: null })).toBe(true));
  it("signée : figée", () => {
    expect(peutModifier({ signedAt: new Date() })).toBe(false);
    expect(peutModifier({ signedAt: "2026-12-11T10:00:00Z" })).toBe(false);
  });
});

describe("messageNotificationSst : aucun détail", () => {
  const lien = "https://crm.example.com/sante-securite/registre/abc";
  it("texte fixe + lien", () => {
    expect(messageNotificationSst(lien)).toBe(`Un événement de santé-sécurité a été inscrit, ouvre Battlefield : ${lien}`);
  });
  it("ne prend aucune donnée de l'événement (signature : lien et gravité seulement)", () => {
    // Le message ne dépend que du lien : aucun champ (nom, blessure, lieu, description) ne peut s'y glisser.
    expect(messageNotificationSst.length).toBeLessThanOrEqual(2);
    for (const grave of [false, true]) {
      const m = messageNotificationSst(lien, { grave });
      expect(m.replace(lien, "")).not.toMatch(/blessure|bless[ée]|main|doigt|dos|coupure|fracture|hôpital|clinique|secours/i);
      expect(m).toContain("Un événement de santé-sécurité a été inscrit, ouvre Battlefield");
    }
  });
  it("accident grave : marqué urgent, toujours sans détail", () => {
    expect(messageNotificationSst(lien, { grave: true })).toMatch(/^URGENT : /);
  });
});

describe("estAccidentGrave : chacun des cinq cas", () => {
  it.each([...CAS_GRAVES])("%s seul → grave", (cas) => expect(estAccidentGrave([cas])).toBe(true));
  it("décès", () => expect(estAccidentGrave(["DECES"])).toBe(true));
  it("perte d'un membre ou de son usage", () => expect(estAccidentGrave(["MEMBRE"])).toBe(true));
  it("traumatisme physique important", () => expect(estAccidentGrave(["TRAUMATISME"])).toBe(true));
  it("plusieurs travailleurs blessés", () => expect(estAccidentGrave(["PLUSIEURS_BLESSES"])).toBe(true));
  it("dommages matériels importants", () => expect(estAccidentGrave(["DOMMAGES"])).toBe(true));
  it("aucun cas, liste vide, null ou valeur inconnue → pas grave", () => {
    expect(estAccidentGrave([])).toBe(false);
    expect(estAccidentGrave(null)).toBe(false);
    expect(estAccidentGrave(undefined)).toBe(false);
    expect(estAccidentGrave(["AUTRE", 3])).toBe(false);
  });
});

describe("seuil des dommages : jamais codé en dur", () => {
  it("non saisi → à faire saisir par l'administrateur", () => {
    expect(libelleDommages(null)).toContain("seuil à faire saisir par l'administrateur");
    expect(libelleDommages(0)).toContain("seuil à faire saisir par l'administrateur");
  });
  it("saisi → affiché", () => expect(libelleDommages(175000)).toMatch(/175\s?000/));
});

describe("suivi et correctifs", () => {
  it("suivi : garde les dates, ignore le reste", () => expect(lireSuivi({ a: "2026-12-01", b: 3, c: "" })).toEqual({ a: "2026-12-01" }));
  it("correctif en retard : échéance passée et pas fait", () => {
    expect(correctifEnRetard({ echeance: "2026-12-01", faitLe: null }, "2026-12-11")).toBe(true);
    expect(correctifEnRetard({ echeance: "2026-12-01", faitLe: "2026-12-02" }, "2026-12-11")).toBe(false);
    expect(correctifEnRetard({ echeance: "2026-12-20", faitLe: null }, "2026-12-11")).toBe(false);
    expect(correctifEnRetard({ echeance: null, faitLe: null }, "2026-12-11")).toBe(false);
  });
});
