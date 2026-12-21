import { describe, expect, it, vi } from "vitest";

vi.mock("@/auth", async () => (await import("@/audit-isolation/mocks")).fabriqueAuth());
vi.mock("next/headers", async () => (await import("@/audit-isolation/mocks")).fabriqueNextHeaders());
vi.mock("next/cache", async () => (await import("@/audit-isolation/mocks")).fabriqueNextCache());
vi.mock("@/lib/environnement", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueEnvironnement(orig));
vi.mock("@/lib/envoi/garde", async (orig) => (await import("@/audit-isolation/mocks")).fabriqueGardeEnvoi(orig));

import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { currentUser } from "@/lib/session";
import { roleMembre, organisationDeLaSession, membreActif } from "@/lib/organisation/session";
import { statutOrganisation } from "@/lib/organisation/statut";
import { getOrgId } from "@/lib/organisation/contexte";
import { preparerBanc } from "./banc";
import { requeteJeton } from "./comptes-aides";

const banc = preparerBanc();
const borne = <T,>(nom: string, p: Promise<T>): Promise<string> =>
  Promise.race([p.then((v) => `${nom}: OK ${JSON.stringify(v)?.slice(0, 80)}`, (e) => `${nom}: ERREUR ${(e as Error)?.name} ${(e as Error)?.message?.slice(0, 120)}`), new Promise<string>((r) => setTimeout(() => r(`${nom}: BLOQUÉ (4 s)`), 4000))]);

describe("[ISO-SESSION-01] aucune lecture de la session ne s'attend elle-même (interblocage reproduit le 2026-12-19)", () => {
  it("étapes", async () => {
    const b = banc();
    const m = b.membreDesDeux;
    const sortie: string[] = [];
    for (const [nom, fn] of [
      ["auth", () => auth()],
      ["statut", () => statutOrganisation(b.B.id)],
      ["membreActif", () => membreActif(m.id, b.B.id)],
      ["roleMembre", () => roleMembre(m.id, b.B.id)],
      ["organisationDeLaSession", () => organisationDeLaSession()],
      ["getOrgId", () => getOrgId()],
      ["currentUser", () => currentUser()],
    ] as [string, () => Promise<unknown>][]) {
      sortie.push(await requeteJeton(m, b.B.id, () => borne(nom, fn()), "OFFICE"));
    }
    await prisma.membership.update({ where: { userId_organizationId: { userId: m.id, organizationId: b.B.id } }, data: { role: "FIELD" } });
    sortie.push(await requeteJeton(m, b.B.id, () => borne("roleMembre après update", roleMembre(m.id, b.B.id)), "OFFICE"));
    sortie.push(await requeteJeton(m, b.B.id, () => borne("currentUser après update", currentUser()), "OFFICE"));
    await prisma.membership.update({ where: { userId_organizationId: { userId: m.id, organizationId: b.B.id } }, data: { role: "OFFICE" } });
    expect(sortie.join("\n")).not.toContain("BLOQUÉ");
  }, 120_000);
});
