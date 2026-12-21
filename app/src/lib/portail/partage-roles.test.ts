/**
 * BLOQUANT — « Partager avec les sous-traitants » est réservé aux comptes de OPERATRICE (bureau).
 * L'action passe par action() avec ses rôles : sans session → /login ; compte SOUS_TRAITANT → /portail
 * (il n'a jamais de session CRM) ; terrain → refusé ; bureau, admin, superadmin → admis.
 * Dans les cas refusés, rien n'est partagé (portailOperatrice.partagerDocument / retirerPartage jamais appelés).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  session: null as null | { user: { id: string; name: string; email: string; role: string } },
  partager: vi.fn(async () => ({ ok: true })),
  retirer: vi.fn(async () => ({ ok: true })),
}));
// Session CRM : nulle pour un compte SOUS_TRAITANT (verrou n° 2 de src/auth.ts) ; session brute : telle quelle.
vi.mock("@/auth", () => ({
  auth: async () => (h.session && h.session.user.role !== "SOUS_TRAITANT" ? h.session : null),
  authBrut: async () => h.session,
}));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => { throw Object.assign(new Error("NEXT_REDIRECT"), { digest: `NEXT_REDIRECT;replace;${url};307;` }); },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/journal", () => ({ journal: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));
vi.mock("@/lib/portail/operatrice", () => ({ partagerDocument: h.partager, retirerPartage: h.retirer }));

import { partagerAvecSousTraitants, retirerDuPartage } from "@/app/(app)/projets/partage-actions";

const connecte = (role: string) => { h.session = { user: { id: `u-${role}`, name: role, email: `${role}@x.test`, role } }; };
const redirige = async (p: Promise<unknown>) => {
  try { await p; return null; } catch (e) { return String((e as { digest?: string }).digest ?? e).split(";")[2]; }
};

beforeEach(() => { vi.clearAllMocks(); h.session = null; });

describe("partage avec les sous-traitants — rôles", () => {
  it("SANS SESSION : refusé (→ /login), rien n'est partagé", async () => {
    expect(await redirige(partagerAvecSousTraitants("p1", "d1"))).toBe("/login");
    expect(await redirige(retirerDuPartage("p1", "d1"))).toBe("/login");
    expect(h.partager).not.toHaveBeenCalled();
    expect(h.retirer).not.toHaveBeenCalled();
  });
  it("compte SOUS_TRAITANT : refusé (→ /portail), rien n'est partagé", async () => {
    connecte("SOUS_TRAITANT");
    expect(await redirige(partagerAvecSousTraitants("p1", "d1"))).toBe("/portail");
    expect(await redirige(retirerDuPartage("p1", "d1"))).toBe("/portail");
    expect(h.partager).not.toHaveBeenCalled();
    expect(h.retirer).not.toHaveBeenCalled();
  });
  it("compte TERRAIN (FIELD) : refusé (→ /m/jour, son accueil)", async () => {
    connecte("FIELD");
    expect(await redirige(partagerAvecSousTraitants("p1", "d1"))).toBe("/m/jour");
    expect(h.partager).not.toHaveBeenCalled();
  });
  it.each(["OFFICE", "ADMIN", "SUPERADMIN"])("compte de Exemple %s : admis, l'utilisateur de la SESSION est transmis", async (role) => {
    connecte(role);
    expect(await partagerAvecSousTraitants("p1", "d1")).toEqual({ ok: true });
    expect(h.partager).toHaveBeenCalledWith(expect.objectContaining({ id: `u-${role}`, role }), "p1", "d1", false);
    expect(await retirerDuPartage("p1", "d1")).toEqual({ ok: true });
    expect(h.retirer).toHaveBeenCalledWith(expect.objectContaining({ id: `u-${role}` }), "p1", "d1");
  });
  it("source : les deux actions sont dans l'enveloppe action() avec roles ADMIN/OFFICE, sous forme de fabrique", () => {
    const code = readFileSync(path.resolve(__dirname, "../../app/(app)/projets/partage-actions.ts"), "utf8");
    expect(code).toMatch(/^"use server";/);
    expect(code).toContain('const ROLES = ["ADMIN", "OFFICE"] as const;');
    expect(code.match(/= action\(\{ nom: "portail\.(partager-document|retirer-partage)", roles: \[\.\.\.ROLES\] \}, \(\) => async \(/g)).toHaveLength(2);
    expect(code).not.toMatch(/SOUS_TRAITANT"|"connecte"|"finance"/);
    // Aucune autre fonction exportée (rien d'appelable sans l'enveloppe).
    expect([...code.matchAll(/^export (?:const|async function|function) (\w+)/gm)].map((m) => m[1])).toEqual(["partagerAvecSousTraitants", "retirerDuPartage"]);
  });
});
