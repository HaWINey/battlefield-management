/** L5-07 — manifeste : raccourcis du terrain, même adresse de départ pour tous (redirection par rôle). */
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/organisation/parametres", () => ({ getIdentite: vi.fn() }));
vi.mock("@/lib/marque/marque", () => ({ cheminFichierMarque: vi.fn(() => "/marque/icone.png") }));
vi.mock("@/lib/organisation/contexte", () => ({ organisationConnue: vi.fn() }));

import manifest from "./manifest";
import { getIdentite } from "@/lib/organisation/parametres";
import { organisationConnue } from "@/lib/organisation/contexte";

const ATTENDUS = ["/m/jour", "/pointage", "/m/urgence", "/m/recu", "/m/widgets"];

describe("manifeste (L5-07)", () => {
  beforeEach(() => {
    vi.mocked(getIdentite).mockReset();
    vi.mocked(organisationConnue).mockReset();
  });

  it("plateforme : raccourcis Ma journée, Pointer, Urgence, Scanner un reçu, Mes widgets ; départ /dashboard", async () => {
    vi.mocked(organisationConnue).mockResolvedValue(null); // sans session : manifeste de la plateforme, sans lire l'identité
    const m = await manifest();
    expect(m.start_url).toBe("/dashboard");
    expect(m.shortcuts?.map((s) => s.url)).toEqual(ATTENDUS);
    expect(m.shortcuts?.every((s) => s.name.length > 0)).toBe(true);
  });

  it("autre organisation : son nom, et les mêmes raccourcis", async () => {
    vi.mocked(organisationConnue).mockResolvedValue("org_b");
    vi.mocked(getIdentite).mockResolvedValue({ nom: "Excavation Tremblay", marque: { operatrice: false } } as never);
    const m = await manifest();
    expect(m.name).toBe("Excavation Tremblay");
    expect(m.shortcuts?.map((s) => s.url)).toEqual(ATTENDUS);
  });
});
