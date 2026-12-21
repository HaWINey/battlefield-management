/** Vague 18 — générateurs de l'écran d'accueil : script Scriptable (iPhone), formules KWGT (Android), résumé du JSON. */
import { afterEach, describe, expect, it } from "vitest";
import { genererScriptScriptable } from "./scriptable";
import { formulesKwgt } from "./android";
import { lienDe, resumeDonnees } from "./ecran";

const ORIGINE = "https://crm.exemple.ca";
const JETON = "A".repeat(20) + "b_c-" + "9".repeat(19);
const URL_ECRAN = `${ORIGINE}/api/widgets/ecran/${JETON}`;

describe("script Scriptable", () => {
  const avant = { ...process.env };
  afterEach(() => {
    process.env = { ...avant };
  });

  it("contient l'URL du lien et l'origine du CRM, en littéraux JSON", () => {
    const s = genererScriptScriptable({ urlDonnees: URL_ECRAN, origine: ORIGINE, nom: "iPhone de Marc" });
    expect(s).toContain(`const URL_DONNEES = ${JSON.stringify(URL_ECRAN)};`);
    expect(s).toContain(`const ORIGINE = ${JSON.stringify(ORIGINE)};`);
    expect(s).toContain("Script.setWidget");
    expect(s).toContain("config.widgetFamily");
  });

  it("aucun secret autre que le jeton du widget", () => {
    process.env.AUTH_SECRET = "secret-auth-a-ne-jamais-montrer";
    process.env.INTAKE_SECRET = "secret-intake-a-ne-jamais-montrer";
    const s = genererScriptScriptable({ urlDonnees: URL_ECRAN, origine: ORIGINE, nom: "x" });
    expect(s).not.toContain("secret-auth");
    expect(s).not.toContain("secret-intake");
    // Le jeton n'apparaît qu'une fois (dans l'URL) ; aucune autre longue chaîne aléatoire.
    expect(s.split(JETON).length - 1).toBe(1);
    expect((s.match(/[A-Za-z0-9_-]{40,}/g) ?? []).filter((m) => m !== JETON)).toEqual([]);
  });

  it("le nom ne peut pas casser le commentaire ni injecter du code", () => {
    const s = genererScriptScriptable({ urlDonnees: URL_ECRAN, origine: ORIGINE, nom: "a */ alert(1) /*\nfetch()" });
    expect(s.split("\n")[0]).not.toContain("*/");
    expect(s).not.toMatch(/^fetch\(\)/m);
  });

  it("refuse une URL qui n'est pas un lien de widgets du CRM, ou une origine sans https", () => {
    expect(() => genererScriptScriptable({ urlDonnees: "https://ailleurs.ca/x", origine: ORIGINE, nom: "x" })).toThrow();
    expect(() => genererScriptScriptable({ urlDonnees: `${URL_ECRAN}";alert(1)//`, origine: ORIGINE, nom: "x" })).toThrow();
    expect(() => genererScriptScriptable({ urlDonnees: URL_ECRAN.replace("https", "http"), origine: "http://crm.exemple.ca", nom: "x" })).toThrow();
  });
});

describe("formules KWGT", () => {
  it("une formule titre + résumé par widget, pointant vers le lien", () => {
    const f = formulesKwgt(URL_ECRAN, ["Ma journée", "Mes tâches"]);
    expect(f).toHaveLength(2);
    expect(f[1].formuleResume).toBe(`$wg("${URL_ECRAN}", json, ".widgets[1].resume")$`);
    expect(f[0].formuleTitre).toContain(".widgets[0].titre");
  });
  it("refuse un lien douteux", () => {
    expect(() => formulesKwgt(`${URL_ECRAN}")$`, ["x"])).toThrow();
  });
});

describe("résumé et lien d'un widget", () => {
  it("résume chaque forme en une ligne", () => {
    expect(resumeDonnees({ genre: "chiffre", valeur: "7 h 30", libelle: "aujourd'hui" })).toBe("7 h 30 aujourd'hui");
    expect(resumeDonnees({ genre: "liste", lignes: [{ titre: "Pose", valeur: "8 h" }, { titre: "Visite" }], plus: 2 })).toBe("Pose (8 h) · Visite +2");
    expect(resumeDonnees({ genre: "progression", valeur: 3, cible: 5, libelle: "Tâches" })).toBe("Tâches : 3 / 5");
    expect(resumeDonnees({ genre: "vide", message: "Rien" })).toBe("Rien");
  });
  it("lien interne seulement", () => {
    expect(lienDe({ genre: "texte", texte: "x", lien: "/m/jour" })).toBe("/m/jour");
    expect(lienDe({ genre: "texte", texte: "x", lien: "//evil.com" })).toBeNull();
    expect(lienDe({ genre: "actions", boutons: [{ libelle: "Pointer", lien: "/pointage" }] })).toBe("/pointage");
  });
});
