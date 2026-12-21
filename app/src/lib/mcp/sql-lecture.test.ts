import { describe, expect, it } from "vitest";
import { nettoyerLignes, verifierRequete } from "./sql-lecture";

describe("verifierRequete", () => {
  it("accepte SELECT et WITH, avec ou sans point-virgule final", () => {
    expect(verifierRequete('select * from "Expense" where "projectId" = \'x\'')).toBeNull();
    expect(verifierRequete('with t as (select 1 as a) select a from t;')).toBeNull();
  });
  it("accepte un mot interdit DANS un texte cité ou un commentaire", () => {
    expect(verifierRequete("select * from \"Client\" where name ilike '%delete%' -- update")).toBeNull();
  });
  it("refuse les écritures et commandes", () => {
    for (const q of ['update "Client" set name = \'x\'', 'delete from "Lead"', "insert into x values (1)", 'drop table "Lead"', "set role postgres", "copy x to '/tmp/a'"]) {
      expect(verifierRequete(q)).not.toBeNull();
    }
    expect(verifierRequete('with x as (delete from "Lead" returning *) select * from x')).not.toBeNull();
  });
  it("refuse plusieurs instructions", () => {
    expect(verifierRequete('select 1; delete from "Lead"')).not.toBeNull();
  });
  it("refuse les tables de secrets et les fonctions système", () => {
    expect(verifierRequete('select * from "AppSetting"')).not.toBeNull();
    expect(verifierRequete("select * from appsetting")).not.toBeNull();
    expect(verifierRequete("select pg_read_file('/etc/passwd')")).not.toBeNull();
    expect(verifierRequete("select * from information_schema.tables")).not.toBeNull();
    expect(verifierRequete("select * from pg_catalog.pg_authid")).not.toBeNull();
  });
});

describe("nettoyerLignes", () => {
  it("retire les colonnes secrètes et convertit les valeurs", () => {
    const { lignes, colonnesMasquees } = nettoyerLignes([
      { email: "a@b", passwordHash: "x", pinHash: "y", jeton: "z", n: BigInt(3), d: new Date("2026-01-02T00:00:00Z") },
    ]);
    expect(lignes[0]).toEqual({ email: "a@b", n: 3, d: "2026-01-02T00:00:00.000Z" });
    expect(colonnesMasquees.sort()).toEqual(["jeton", "passwordHash", "pinHash"]);
  });
});
