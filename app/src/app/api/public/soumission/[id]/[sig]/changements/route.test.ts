import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  quote: { findUnique: vi.fn() },
  limite: vi.fn(),
  enregistrer: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: {}, sqlOrg: () => ({}) }));
vi.mock("@/lib/organisation/db", () => ({ prismaOrg: async () => ({ db: { quote: h.quote }, orgId: "org1" }) }));
vi.mock("@/lib/organisation/ligne", () => ({ dansOrgDeLigne: (_t: string, _c: string, _v: string, fn: () => unknown) => fn() }));
vi.mock("@/lib/organisation/statut", () => ({ reponseIndisponible: () => new Response("indisponible", { status: 503 }) }));
vi.mock("@/lib/journal", () => ({ journal: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }, ignorerErreur: () => () => undefined }));
vi.mock("@/lib/notify-admin", () => ({ texterAdmin: vi.fn(async () => undefined), lienCrm: (c: string) => c }));
vi.mock("@/lib/audit", () => ({ recordAudit: vi.fn(async () => undefined) }));
vi.mock("@/lib/organisation/contexte", () => ({ getOrgId: async () => "org1" }));
vi.mock("@/lib/securite/limite-base", () => ({ limiteParFenetre: h.limite, ipPourLimite: () => "1.2.3.4" }));
vi.mock("@/lib/soumissions/demande-changements", async (orig) => ({
  ...(await orig<typeof import("@/lib/soumissions/demande-changements")>()),
  enregistrerDemandeChangements: h.enregistrer,
}));

import { POST } from "./route";
import { signQuoteToken } from "@/lib/public-link";

const appel = (sig: string, body: unknown) =>
  POST(new Request("https://crm.test/api/public/soumission/q1/x/changements", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), { params: { id: "q1", sig } });

const envoyee = {
  id: "q1", numero: "SOU-2026-0001", status: "ENVOYE", signedAt: null, brouillonAnnuleLe: null, dateValidite: null, createdAt: new Date("2026-12-10T12:00:00Z"),
  leadId: "l1", clientId: null, client: null, lead: { title: "Cuisine Tremblay", contacts: [{ nom: "Julie Tremblay" }] },
};

describe("POST changements (L4-12)", () => {
  beforeEach(() => {
    vi.stubEnv("AUTH_SECRET", "secret-test");
    h.quote.findUnique.mockResolvedValue(envoyee);
    h.limite.mockResolvedValue({ ok: true, compte: 1 });
    h.enregistrer.mockResolvedValue({ etapeChangee: true });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it("lien faux → 403, rien d'écrit", async () => {
    expect((await appel("faux", { texte: "x" })).status).toBe(403);
    expect(h.enregistrer).not.toHaveBeenCalled();
  });

  it("texte vide → 400", async () => {
    expect((await appel(signQuoteToken("q1"), { texte: " " })).status).toBe(400);
    expect(h.enregistrer).not.toHaveBeenCalled();
  });

  it("soumission signée → 409 ; refusée → 410 ; rien d'écrit", async () => {
    h.quote.findUnique.mockResolvedValue({ ...envoyee, signedAt: new Date(), status: "ACCEPTE" });
    expect((await appel(signQuoteToken("q1"), { texte: "x" })).status).toBe(409);
    h.quote.findUnique.mockResolvedValue({ ...envoyee, status: "REFUSE" });
    expect((await appel(signQuoteToken("q1"), { texte: "x" })).status).toBe(410);
    expect(h.enregistrer).not.toHaveBeenCalled();
  });

  it("4e demande du jour → 429, rien d'écrit", async () => {
    h.limite.mockResolvedValueOnce({ ok: false, compte: 4 });
    expect((await appel(signQuoteToken("q1"), { texte: "x" })).status).toBe(429);
    expect(h.limite).toHaveBeenCalledWith("soumission-changements:lien:q1", 3, 24 * 60 * 60_000);
    expect(h.enregistrer).not.toHaveBeenCalled();
  });

  it("demande valide → 200 et effets appelés avec le texte et la préférence d'appel", async () => {
    const res = await appel(signQuoteToken("q1"), { texte: "Retirer l'option 2", rappel: true });
    expect(res.status).toBe(200);
    expect(h.enregistrer).toHaveBeenCalledWith(
      expect.objectContaining({ id: "q1", numero: "SOU-2026-0001", leadId: "l1", nom: "Julie Tremblay" }),
      { texte: "Retirer l'option 2", rappel: true },
    );
  });
});
