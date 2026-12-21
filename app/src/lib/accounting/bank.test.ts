import { describe, expect, it } from "vitest";
import { aAjouterSelonJourMontant, decouperLigneCsv, lireReleveCsv, parseBankCsv, parseMontant } from "./bank";

const jour = (d: Date) => d.toISOString().slice(0, 10);

describe("lecture d'un relevé CSV (L2B-24)", () => {
  it("guillemets : « \"1,234.56\" » est un seul montant, pas 234,56", () => {
    const t = parseBankCsv('2026-06-01,"Dépôt client, chantier A","1,234.56"');
    expect(t).toHaveLength(1);
    expect(t[0].montant).toBe(1234.56);
    expect(t[0].description).toBe("Dépôt client, chantier A");
    expect(jour(t[0].date)).toBe("2026-06-01");
  });
  it("milliers et décimales : formats français et anglais, parenthèses = négatif", () => {
    expect(parseMontant("1 234,56")).toBe(1234.56);
    expect(parseMontant("1.234,56")).toBe(1234.56);
    expect(parseMontant("$ 1,234.56")).toBe(1234.56);
    expect(parseMontant("-85.40")).toBe(-85.4);
    expect(parseMontant("(85.40)")).toBe(-85.4);
    expect(parseMontant("abc")).toBeNull();
  });
  it("point-virgule : la virgule est décimale", () => {
    const t = parseBankCsv("01/06/2026;Essence;-85,40");
    expect(t[0].montant).toBe(-85.4);
    expect(jour(t[0].date)).toBe("2026-06-01");
  });
  it("format retrait / dépôt / solde : le solde n'est jamais lu", () => {
    const csv = [
      "Date,Description,Retrait,Dépôt,Solde",
      "2026-06-01,Dépôt client,,1149.75,5149.75",
      '2026-06-03,Essence,85.40,,"5,064.35"',
    ].join("\n");
    const r = lireReleveCsv(csv);
    expect(r.entetes).toEqual(["Date", "Description", "Retrait", "Dépôt", "Solde"]);
    expect(r.transactions.map((t) => t.montant)).toEqual([1149.75, -85.4]);
    expect(r.transactions.map((t) => t.description)).toEqual(["Dépôt client", "Essence"]);
  });
  it("en-tête avec colonne montant et colonnes dans un autre ordre", () => {
    const r = lireReleveCsv("Description,Montant,Date,Balance\nLoyer,-1500.00,2026-07-01,2000");
    expect(r.transactions).toEqual([{ date: new Date("2026-07-01T00:00:00Z"), description: "Loyer", montant: -1500 }]);
  });
  it("sans en-tête à plus de 3 colonnes : refusé (montant ambigu), sauf mappage donné", () => {
    const csv = "2026-06-01,Essence,-85.40,5064.35";
    expect(lireReleveCsv(csv).erreur).toMatch(/en-tête/);
    expect(lireReleveCsv(csv, { date: 0, description: [1], montant: 2 }).transactions[0].montant).toBe(-85.4);
  });
  it("découpage : guillemet doublé dans une cellule", () => {
    expect(decouperLigneCsv('a,"b ""c"", d",e', ",")).toEqual(["a", 'b "c", d', "e"]);
  });
});

describe("import sans doublon (jour, montant)", () => {
  const tx = (iso: string, montant: number) => ({ date: new Date(`${iso}T00:00:00Z`), description: "x", montant });
  it("réimporter le même relevé = 0 ajout", () => {
    const fichier = [tx("2026-06-01", 1149.75), tx("2026-06-03", -85.4)];
    const r = aAjouterSelonJourMontant(fichier, fichier.map(({ date, montant }) => ({ date, montant })));
    expect(r).toEqual({ nouvelles: [], ignorees: 2 });
  });
  it("deux achats identiques le même jour, un seul en base = un ajouté", () => {
    const r = aAjouterSelonJourMontant([tx("2026-06-03", -15.31), tx("2026-06-03", -15.31)], [{ date: new Date("2026-06-03T00:00:00Z"), montant: -15.31 }]);
    expect(r.nouvelles).toHaveLength(1);
    expect(r.ignorees).toBe(1);
  });
});
