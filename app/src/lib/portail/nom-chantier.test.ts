import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { FORMULE_SQL_NOM_CHANTIER, libellesFichesPubliques, nomChantierPublic } from "./nom-chantier";

const SQL = readFileSync(path.resolve(__dirname, "../../../prisma/portail/portail-base.sql"), "utf8").replace(/--.*$/gm, "");
const vue = (nom: string) => SQL.match(new RegExp(`CREATE VIEW portail\\.${nom} [\\s\\S]*?;`))?.[0] ?? "";

describe("nom neutre d'un chantier (L1-06)", () => {
  it("numéro du projet + ville", () => {
    expect(nomChantierPublic({ id: "cmabcdef123456", numero: "0412", city: "Lévis" })).toBe("Chantier 0412 · Lévis");
  });
  it("sans numéro : 6 derniers caractères de l'id, en majuscules ; sans ville : rien après", () => {
    expect(nomChantierPublic({ id: "cmabcdef12x9k4", numero: null, city: null })).toBe("Chantier 12X9K4");
    expect(nomChantierPublic({ id: "cmabcdef12x9k4", numero: "  ", city: "  " })).toBe("Chantier 12X9K4");
  });
  it("aucune donnée du client n'entre dans le nom (seulement id, numéro, ville)", () => {
    const p = { id: "cmabcdef123456", numero: null, city: "Québec", name: "Jean Tremblay", address: "12 rue des Érables" };
    expect(nomChantierPublic(p)).not.toMatch(/Tremblay|Érables/);
  });
  it("la vue portail.projet utilise EXACTEMENT la même formule et n'expose plus le nom du projet", () => {
    const v = vue("projet");
    expect(v).toContain(`${FORMULE_SQL_NOM_CHANTIER} AS nom`);
    expect(v).not.toMatch(/p\.name/);
  });
  it("la vue portail.fiche n'expose plus le nom libre de la fiche ; portail.document masque les noms qui contiennent celui du projet", () => {
    expect(vue("fiche")).toContain("f.type::text AS nom");
    expect(vue("fiche")).not.toMatch(/f\.nom/);
    const doc = vue("document");
    expect(doc).toMatch(/THEN 'Document ' \|\| row_number\(\)/);
    expect(doc).toMatch(/ELSE d\.nom END AS nom/);
    expect(doc).not.toMatch(/pj\.name AS/);
  });
});

describe("libellés des fiches au portail", () => {
  it("type de pièce seulement, numéroté quand deux fiches ont le même type", () => {
    expect(libellesFichesPubliques([{ type: "CUISINE" }, { type: "SALLE_DE_BAIN" }, { type: "CUISINE" }])).toEqual(["Cuisine 1", "Salle de bain", "Cuisine 2"]);
    expect(libellesFichesPubliques([{ type: "INCONNU" }])).toEqual(["Pièce"]);
  });
});
