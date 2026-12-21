import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { CUISINE } from "../exemples";
import { BOM, classeurReleve, csvJournal, csvMurs, csvOuvertures, libelleCible, nombreFr, versCsv, type LigneJournal } from "./tableur";

const JOURNAL: LigneJournal[] = [
  { cible: "mur:m1", mm: 1360, texteBrut: "53.54\"", source: "RUBAN", suite: "RETENUE", appareil: "T1R", prisLe: new Date("2026-12-14T15:30:00Z"), prisPar: "Jean" },
  { cible: "element:e1:largeur", mm: 1130, source: "DOIGT", suite: "RETENUE", prisLe: "2026-12-14T15:31:00Z" },
];

describe("CSV pour Excel en français", () => {
  it("BOM, point-virgule, virgule décimale, CRLF, guillemets au besoin", () => {
    const csv = versCsv([["a", "b;c", 'd"e'], [1.5, 1234, null]]);
    expect(csv.startsWith(BOM)).toBe(true);
    expect(csv).toBe(`${BOM}a;"b;c";"d""e"\r\n1,5;1234;\r\n`);
    expect(nombreFr(12.3456)).toBe("12,35");
  });

  it("une formule n'est jamais exécutée par Excel", () => {
    expect(versCsv([["=SOMME(A1)"]])).toBe(`${BOM}'=SOMME(A1)\r\n`);
    expect(versCsv([[-12.5]])).toBe(`${BOM}-12,5\r\n`);
  });

  it("table des murs : une ligne par mur, mm et po, état", () => {
    const lignes = csvMurs(CUISINE).replace(BOM, "").trim().split("\r\n");
    expect(lignes).toHaveLength(1 + CUISINE.murs.length);
    expect(lignes[0].split(";")[0]).toBe("No");
    const m1 = lignes[1].split(";");
    expect(m1.slice(0, 6)).toEqual(["1", "Alcôve — fond", "E (0)", "1360", "53,54", "Confirmée sur place"]);
    expect(lignes[4].split(";")[5]).toBe("Estimée");
  });

  it("ouvertures avec position calculée, journal avec libellés de cible et heure de Québec", () => {
    const ouv = csvOuvertures(CUISINE).replace(BOM, "").trim().split("\r\n");
    expect(ouv.length).toBe(1 + CUISINE.elements.filter((e) => ["PORTE", "FENETRE", "OUVERTURE"].includes(e.type)).length);
    expect(ouv[1].split(";").slice(0, 4)).toEqual(["Fenêtre", "", "Mur 6", "1860"]);
    const j = csvJournal(CUISINE, JOURNAL).replace(BOM, "").trim().split("\r\n");
    expect(j[1].split(";").slice(1, 4)).toEqual(["Mur 1", "1360", "53,54"]);
    expect(j[1]).toContain("2026-12-14");
    expect(j[1]).toContain("10 h 30"); // 15 h 30 UTC = 10 h 30 à Québec
    expect(j[1].endsWith("Jean")).toBe(true);
    expect(csvJournal(CUISINE, JOURNAL, { avecPersonnes: false })).not.toContain("Jean");
    expect(libelleCible(CUISINE, "element:e1:largeur")).toBe("Fenêtre : largeur");
  });

  it("classeur xlsx relu : feuilles et nombres", () => {
    const buf = classeurReleve(CUISINE, JOURNAL, [{ libelle: "Surface", valeur: 12.5, unite: "pi²", etat: "MESUREE", confiance: 100 }]);
    const wb = XLSX.read(buf, { type: "buffer" });
    expect(wb.SheetNames).toEqual(["Murs", "Ouvertures", "Éléments", "Journal des mesures", "Quantités"]);
    const murs = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets.Murs);
    expect(murs[0]["Longueur (mm)"]).toBe(1360);
    const q = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets["Quantités"]);
    expect(q[0].Valeur).toBe(12.5);
  });
});
