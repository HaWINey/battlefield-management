/** L5-08 — routes de la tablette : appareil révoqué = 401 et témoin effacé ; NIP jamais pointé sans appareil valide. */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
// lib/pap/api importe la session (next-auth) : seule la lecture du corps sert ici.
vi.mock("@/lib/pap/api", () => ({ lireJson: async (req: Request) => { try { return JSON.parse(await req.text()); } catch { return null; } } }));
vi.mock("@/lib/journal", () => ({ journal: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/kiosque/appareil", () => ({ verifierAppareil: vi.fn(), pointerAuKiosque: vi.fn(), employesDuKiosque: vi.fn() }));

import { POST } from "./route";
import { GET } from "../employes/route";
import { employesDuKiosque, pointerAuKiosque, verifierAppareil } from "@/lib/kiosque/appareil";
import { genererJetonAppareil } from "@/lib/kiosque/pur";

const jeton = genererJetonAppareil();
const corps = { resourceId: "e1", nip: "1234", type: "ENTREE", idClient: "3f1c2b9a-1111-4222-8333-444455556666" };
const MEME_SITE = { origin: "https://crm.exemple.ca", "x-forwarded-host": "crm.exemple.ca" };
const requete = (c: unknown, temoin: string | null = `bm_kiosque=${jeton}`, entetes: Record<string, string> = { "content-type": "application/json", ...MEME_SITE }) =>
  new Request("https://crm.exemple.ca/api/kiosque/pointage", { method: "POST", headers: { ...entetes, ...(temoin ? { cookie: temoin } : {}) }, body: JSON.stringify(c) });

describe("POST /api/kiosque/pointage", () => {
  beforeEach(() => vi.clearAllMocks());

  it("anti-CSRF : sans Origin, Origin d'un autre site ou corps non JSON → 403, rien vérifié ni pointé", async () => {
    vi.mocked(verifierAppareil).mockResolvedValue({ ok: true, appareil: { id: "a1", nom: "R", organizationId: "orgA" } });
    for (const entetes of [
      { "content-type": "application/json", "x-forwarded-host": "crm.exemple.ca" },
      { "content-type": "application/json", origin: "https://pirate.exemple.com", "x-forwarded-host": "crm.exemple.ca" },
      { "content-type": "text/plain", ...MEME_SITE },
    ] as Record<string, string>[]) {
      expect((await POST(requete(corps, undefined, entetes))).status).toBe(403);
    }
    expect(verifierAppareil).not.toHaveBeenCalled();
    expect(pointerAuKiosque).not.toHaveBeenCalled();
  });

  it("appareil révoqué : 401, témoin effacé, aucun pointage", async () => {
    vi.mocked(verifierAppareil).mockResolvedValue({ ok: false, raison: "revoque" });
    const r = await POST(requete(corps));
    expect(r.status).toBe(401);
    expect((await r.json()).raison).toBe("revoque");
    expect(r.headers.get("set-cookie")).toMatch(/bm_kiosque=;.*Max-Age=0/i);
    expect(pointerAuKiosque).not.toHaveBeenCalled();
  });

  it("sans témoin : 401 (jeton absent passé tel quel à la vérification)", async () => {
    vi.mocked(verifierAppareil).mockResolvedValue({ ok: false, raison: "inconnu" });
    const r = await POST(requete(corps, null));
    expect(r.status).toBe(401);
    expect(vi.mocked(verifierAppareil).mock.calls[0][0]).toBeNull();
  });

  it("appareil valide, demande sans type explicite : 400, rien pointé", async () => {
    vi.mocked(verifierAppareil).mockResolvedValue({ ok: true, appareil: { id: "a1", nom: "R", organizationId: "orgA" } });
    const r = await POST(requete({ ...corps, type: undefined }));
    expect(r.status).toBe(400);
    expect(pointerAuKiosque).not.toHaveBeenCalled();
  });

  it("appareil valide : pointe pour l'appareil vérifié, réponse jamais en cache", async () => {
    const appareil = { id: "a1", nom: "R", organizationId: "orgA" };
    vi.mocked(verifierAppareil).mockResolvedValue({ ok: true, appareil });
    vi.mocked(pointerAuKiosque).mockResolvedValue({ ok: true, type: "ENTREE", prenom: "Julie", heure: null, deja: false });
    const r = await POST(requete(corps));
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(vi.mocked(pointerAuKiosque).mock.calls[0][0]).toBe(appareil);
    expect(vi.mocked(verifierAppareil).mock.calls[0][0]).toBe(jeton);
  });
});

describe("GET /api/kiosque/employes", () => {
  beforeEach(() => vi.clearAllMocks());

  it("prénoms seulement, témoin prolongé (httpOnly, SameSite strict, chemin /api/kiosque)", async () => {
    vi.mocked(verifierAppareil).mockResolvedValue({ ok: true, appareil: { id: "a1", nom: "Roulotte", organizationId: "orgA" } });
    vi.mocked(employesDuKiosque).mockResolvedValue([{ id: "e1", prenom: "Julie" }]);
    const r = await GET(new Request("https://crm.exemple.ca/api/kiosque/employes", { headers: { cookie: `bm_kiosque=${jeton}` } }));
    expect(await r.json()).toEqual({ appareil: "Roulotte", employes: [{ id: "e1", prenom: "Julie" }] });
    const c = r.headers.get("set-cookie") ?? "";
    expect(c).toMatch(/HttpOnly/i);
    expect(c).toMatch(/SameSite=strict/i);
    expect(c).toMatch(/Path=\/api\/kiosque/);
  });
});
