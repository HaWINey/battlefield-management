/** Vague 18 — route publique des widgets du téléphone : 404 sans détail, limite de débit, cache privé, lecture du jeton. */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/securite/limite-base", () => ({ limiteParFenetre: vi.fn(), ipPourLimite: vi.fn(() => "1.2.3.4") }));
vi.mock("@/lib/organisation/statut", () => ({ reponseIndisponible: vi.fn(() => new Response("indisponible", { status: 503 })) }));
vi.mock("@/lib/widgets/charger-jeton", () => ({ chargerWidgetsPour: vi.fn() }));
vi.mock("@/lib/widgets/jeton", async () => {
  const { createHash, randomBytes } = await import("node:crypto");
  return {
    verifierJetonWidget: vi.fn(),
    genererJeton: () => randomBytes(32).toString("base64url"),
    jetonBienForme: (j: unknown) => typeof j === "string" && /^[A-Za-z0-9_-]{43}$/.test(j),
    empreinteJeton: (j: string) => createHash("sha256").update(j).digest("hex"),
  };
});

import { GET } from "./route";
import { limiteParFenetre } from "@/lib/securite/limite-base";
import { chargerWidgetsPour } from "@/lib/widgets/charger-jeton";
import { genererJeton, verifierJetonWidget } from "@/lib/widgets/jeton";

const appel = (jeton: string) => GET(new Request(`https://crm.exemple.ca/api/widgets/ecran/${jeton}`), { params: { jeton } });

describe("GET /api/widgets/ecran/[jeton]", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(limiteParFenetre).mockResolvedValue({ ok: true, compte: 1 });
  });

  it("jeton inconnu : 404 sans détail", async () => {
    vi.mocked(verifierJetonWidget).mockResolvedValue({ ok: false, raison: "inconnu" });
    const r = await appel(genererJeton());
    expect(r.status).toBe(404);
    expect(await r.json()).toEqual({ error: "Introuvable" });
    expect(chargerWidgetsPour).not.toHaveBeenCalled();
  });

  it("jeton mal formé : 404 même réponse, sans compter ni chercher", async () => {
    const r = await appel("pas-un-jeton");
    expect(r.status).toBe(404);
    expect(await r.json()).toEqual({ error: "Introuvable" });
    expect(verifierJetonWidget).not.toHaveBeenCalled();
    expect(limiteParFenetre).not.toHaveBeenCalled();
  });

  it("trop de lectures : 429", async () => {
    vi.mocked(limiteParFenetre).mockResolvedValueOnce({ ok: false, compte: 31 });
    const r = await appel(genererJeton());
    expect(r.status).toBe(429);
    expect(verifierJetonWidget).not.toHaveBeenCalled();
  });

  it("entreprise suspendue : 503", async () => {
    vi.mocked(verifierJetonWidget).mockResolvedValue({ ok: false, raison: "indisponible" });
    expect((await appel(genererJeton())).status).toBe(503);
  });

  it("jeton valide : widgets du jeton seulement, JSON compact, cache privé 60 s", async () => {
    const pose = { cle: "a", widgetId: "terrain.ma-journee", taille: "moyen" as const, options: {} };
    const utilisateur = { id: "u1", role: "FIELD" as const, nom: "Marc", resourceId: null };
    vi.mocked(verifierJetonWidget).mockResolvedValue({ ok: true, jeton: { jetonId: "j1", nom: "iPhone", organizationId: "o1", utilisateur, widgets: [pose] } });
    vi.mocked(chargerWidgetsPour).mockResolvedValue([{ titre: "Ma journée", donnees: { genre: "chiffre", valeur: "3", libelle: "chantiers" } }]);
    const r = await appel(genererJeton());
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("private, max-age=60");
    const corps = await r.json();
    expect(corps.widgets).toEqual([{ titre: "Ma journée", donnees: { genre: "chiffre", valeur: "3", libelle: "chantiers" }, resume: "3 chantiers" }]);
    expect(typeof corps.genereLe).toBe("string");
    expect(vi.mocked(chargerWidgetsPour).mock.calls[0].slice(0, 3)).toEqual([utilisateur, "o1", [pose]]);
  });
});
