import { describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import { DUREE_ANNULER_MS, faireAvecAnnuler, type Avis } from "./annuler";

type Action = { label: string; onClick: () => void };

function avisFactice() {
  const success = vi.fn();
  const error = vi.fn();
  const action = (): Action => (success.mock.calls[0][1] as { action: Action }).action;
  return { avis: { success, error } as Avis, success, error, action };
}

const attendre = () => new Promise((r) => setTimeout(r, 0));

describe("L11-13 : faireAvecAnnuler", () => {
  it("tâche cochée puis « Annuler » : le statut d'avant est remis", async () => {
    let statut = "A_FAIRE";
    const set = vi.fn(async (s: string) => { statut = s; return { ok: true }; });
    const f = avisFactice();
    const apres = vi.fn();
    const surAnnule = vi.fn();
    await faireAvecAnnuler({ faire: () => set("FAIT"), defaire: () => set("A_FAIRE"), message: "Tâche faite", apres, surAnnule, avis: f.avis });
    expect(statut).toBe("FAIT");
    expect(apres).toHaveBeenCalledWith({ ok: true });
    expect(f.success).toHaveBeenCalledWith("Tâche faite", expect.objectContaining({ duration: DUREE_ANNULER_MS }));
    expect(f.action().label).toBe("Annuler");
    f.action().onClick();
    await attendre();
    expect(statut).toBe("A_FAIRE");
    expect(surAnnule).toHaveBeenCalledTimes(1);
    expect(f.success).toHaveBeenLastCalledWith("Annulé");
  });

  it("compte désactivé puis « Annuler » : réactivé, un seul défaire même si on clique deux fois", async () => {
    let actif = true;
    const activer = vi.fn(async (a: boolean) => { actif = a; return { ok: true }; });
    const f = avisFactice();
    await faireAvecAnnuler({ faire: () => activer(false), defaire: () => activer(true), message: "Compte désactivé", messageAnnule: "Compte réactivé.", avis: f.avis });
    expect(actif).toBe(false);
    f.action().onClick();
    f.action().onClick();
    await attendre();
    expect(actif).toBe(true);
    expect(activer).toHaveBeenCalledTimes(2);
    expect(f.success).toHaveBeenLastCalledWith("Compte réactivé.");
  });

  it("action en échec : erreur affichée, aucun « Annuler », apres non appelé", async () => {
    const f = avisFactice();
    const defaire = vi.fn();
    const apres = vi.fn();
    const r = await faireAvecAnnuler({ faire: async () => ({ ok: false, error: "Refusé" }), defaire, message: "x", apres, avis: f.avis });
    expect(r.ok).toBe(false);
    expect(f.error).toHaveBeenCalledWith("Refusé");
    expect(f.success).not.toHaveBeenCalled();
    expect(apres).not.toHaveBeenCalled();
  });

  it("défaire en échec : message d'erreur, surAnnule non appelé", async () => {
    const f = avisFactice();
    const surAnnule = vi.fn();
    await faireAvecAnnuler({ faire: async () => ({ ok: true }), defaire: async () => ({ ok: false, error: "Trop tard" }), message: "x", surAnnule, avis: f.avis });
    f.action().onClick();
    await attendre();
    expect(f.error).toHaveBeenCalledWith("Trop tard");
    expect(surAnnule).not.toHaveBeenCalled();
  });
});
