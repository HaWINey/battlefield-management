import { describe, expect, it, vi } from "vitest";
import { CACHE_RLS_MS, evaluerRls, oublierVerificationRls, verifierRlsActif, type EtatTableRls } from "./rls";
import { verifierRequete } from "./sql-lecture";

/** Étape 7 T7.8 — contrôle de Row Level Security de requete_sql (fonction pure, sans base). */
const FILTRE = `("organizationId" = current_setting('app.org_id'::text, true))`;
const ok = (table: string): EtatTableRls => ({ table, rls: true, proprietaire: false, politiques: ["org_isolation"], filtres: [FILTRE] });
const ROLE = { role: "mcp_readonly", superuser: false, bypassrls: false };

describe("T7.8 — evaluerRls", () => {
  it("accepte : rôle ordinaire, RLS actif et politique org_isolation partout", () => {
    expect(evaluerRls(ROLE, [ok("Client"), ok("Lead")])).toBeNull();
  });
  it("refuse un rôle qui contourne RLS (superutilisateur, BYPASSRLS) ou introuvable", () => {
    expect(evaluerRls({ ...ROLE, superuser: true }, [ok("Client")])).toMatch(/contourne.*SUPERUSER/);
    expect(evaluerRls({ ...ROLE, bypassrls: true }, [ok("Client")])).toMatch(/BYPASSRLS/);
    expect(evaluerRls(undefined, [ok("Client")])).toMatch(/introuvable/);
  });
  it("refuse si une table scopée a RLS désactivé (et la nomme)", () => {
    const r = evaluerRls(ROLE, [ok("Client"), { ...ok("Lead"), rls: false }]);
    expect(r).toMatch(/inactif sur Lead/);
  });
  it("refuse si le rôle est propriétaire d'une table (le propriétaire contourne RLS)", () => {
    expect(evaluerRls(ROLE, [{ ...ok("Client"), proprietaire: true }])).toMatch(/propriétaire de Client/);
  });
  it("refuse une politique absente, ajoutée en plus ou au filtre modifié", () => {
    expect(evaluerRls(ROLE, [{ ...ok("Client"), politiques: [], filtres: [] }])).toMatch(/org_isolation absente ou modifiée sur Client/);
    expect(evaluerRls(ROLE, [{ ...ok("Client"), politiques: ["org_isolation", "tout_voir"], filtres: [FILTRE, "true"] }])).toMatch(/Client/);
    expect(evaluerRls(ROLE, [{ ...ok("Client"), filtres: ["true"] }])).toMatch(/Client/);
  });
  it("refuse sans aucune table scopée, ou avec une vue lisible sans security_invoker", () => {
    expect(evaluerRls(ROLE, [])).toMatch(/aucune table/);
    expect(evaluerRls(ROLE, [ok("Client")], ["vue_clients"])).toMatch(/vue_clients/);
  });
  it("abrège une longue liste de tables", () => {
    const r = evaluerRls(ROLE, Array.from({ length: 10 }, (_, i) => ({ ...ok(`T${i}`), rls: false })));
    expect(r).toMatch(/T5 et 4 autre\(s\)/);
  });
});

describe("T7.8 — verifierRlsActif (cache des réussites)", () => {
  const tx = (tables: EtatTableRls[]) => {
    const q = vi.fn(async (sql: { sql: string }) => (sql.sql.includes("pg_roles") ? [ROLE] : sql.sql.includes("relkind IN ('v'") ? [] : tables));
    return { $queryRaw: q as never, q };
  };
  it("réussite gardée 30 s, échec recontrôlé à chaque appel", async () => {
    oublierVerificationRls();
    const bon = tx([ok("Client")]);
    expect(await verifierRlsActif(bon, 1_000)).toBeNull();
    expect(bon.q).toHaveBeenCalledTimes(3);
    expect(await verifierRlsActif(bon, 1_000 + CACHE_RLS_MS - 1)).toBeNull();
    expect(bon.q).toHaveBeenCalledTimes(3);
    const mauvais = tx([{ ...ok("Client"), rls: false }]);
    expect(await verifierRlsActif(mauvais, 1_000 + CACHE_RLS_MS + 1)).toMatch(/inactif/);
    expect(await verifierRlsActif(mauvais, 1_000 + CACHE_RLS_MS + 2)).toMatch(/inactif/);
    expect(mauvais.q).toHaveBeenCalledTimes(6);
    oublierVerificationRls();
  });
});

describe("T7.8 — la requête ne peut pas changer d'organisation", () => {
  it("refuse set_config / current_setting / SET sur app.org_id", () => {
    expect(verifierRequete("select set_config('app.org_id', 'autre', true)")).not.toBeNull();
    expect(verifierRequete("select current_setting('app.org_id')")).not.toBeNull();
    expect(verifierRequete("with x as (select 1) select * from x where 1 = 1 and false or true; set app.org_id = 'b'")).not.toBeNull();
  });
});
