import { describe, expect, it, vi } from "vitest";
import { jugerRole, verifierRoleBase } from "./role-base";

const client = (ligne: Record<string, unknown> | null | Error) => ({
  $queryRawUnsafe: async <T,>() => {
    if (ligne instanceof Error) throw ligne;
    return (ligne ? [ligne] : []) as T;
  },
});

describe("contrôle du rôle de la connexion de l'application (audit 2e organisation, M4)", () => {
  it("jugerRole : crm_app (ni superuser ni bypassrls) = ok ; crm superuser = bloquant en production seulement", () => {
    expect(jugerRole({ utilisateur: "crm_app", bypassrls: false, superuser: false }, true)).toEqual({ ok: true });
    const prod = jugerRole({ utilisateur: "crm", bypassrls: true, superuser: true }, true);
    expect(prod).toMatchObject({ ok: false, bloquer: true });
    expect(jugerRole({ utilisateur: "x", bypassrls: true, superuser: false }, true)).toMatchObject({ ok: false, bloquer: true });
    expect(jugerRole({ utilisateur: "crm", bypassrls: true, superuser: true }, false)).toMatchObject({ ok: false, bloquer: false });
    expect(jugerRole(null, true)).toMatchObject({ ok: false, bloquer: false });
  });

  it("production + rôle qui contourne le RLS : alerte PUIS refus de démarrer", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const alerter = vi.fn(async () => true);
    await expect(verifierRoleBase(client({ u: "crm", bypass: true, superuser: true }), true, alerter)).rejects.toThrow(/RLS est CONTOURNÉ/);
    expect(alerter).toHaveBeenCalledWith("config:role-rls", expect.stringContaining("refuse de démarrer"));
    err.mockRestore();
  });

  it("crm_app : démarre, aucune alerte", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const alerter = vi.fn(async () => true);
    await expect(verifierRoleBase(client({ u: "crm_app", bypass: false, superuser: false }), true, alerter)).resolves.toEqual({ ok: true });
    expect(alerter).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it("hors production : avertissement seulement ; base injoignable : avertissement, jamais de blocage", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const alerter = vi.fn(async () => true);
    await expect(verifierRoleBase(client({ u: "crm", bypass: true, superuser: true }), false, alerter)).resolves.toMatchObject({ ok: false, bloquer: false });
    await expect(verifierRoleBase(client(new Error("ECONNREFUSED")), true, alerter)).resolves.toMatchObject({ ok: false, bloquer: false });
    expect(alerter).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });
});
