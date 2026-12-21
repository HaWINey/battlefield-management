import { describe, expect, it } from "vitest";
import {
  POINTS_AVANT_USAGE,
  descriptionBonInspection,
  enReparationSelon,
  evaluerInspection,
  jetonValide,
  lienMachine,
  trouverMachineParJeton,
  type FiltreJeton,
  type ReponseAvantUsage,
} from "./inspection-avant-usage";

const tousOk = (): ReponseAvantUsage[] => POINTS_AVANT_USAGE.map((p) => ({ cle: p.cle, ok: true }));

describe("evaluerInspection", () => {
  it("tout est OK : aucun échec (pas de bon de travail)", () => {
    const r = evaluerInspection(POINTS_AVANT_USAGE, tousOk());
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.points).toHaveLength(POINTS_AVANT_USAGE.length);
      expect(r.echecs).toEqual([]);
    }
  });

  it("un point échoué avec note : un échec (bon de travail + machine en réparation)", () => {
    const reponses = tousOk();
    reponses[1] = { ...reponses[1], ok: false, note: "Fuite d'huile hydraulique" };
    const r = evaluerInspection(POINTS_AVANT_USAGE, reponses);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.echecs).toEqual([{ cle: POINTS_AVANT_USAGE[1].cle, libelle: POINTS_AVANT_USAGE[1].libelle, ok: false, note: "Fuite d'huile hydraulique" }]);
      expect(enReparationSelon(r.echecs.length)).toBe(true);
      expect(descriptionBonInspection(r.echecs, "Jean")).toContain("Fuite d'huile hydraulique");
    }
  });

  it("un point échoué SANS note : refusé", () => {
    const reponses = tousOk();
    reponses[0] = { cle: reponses[0].cle, ok: false };
    const r = evaluerInspection(POINTS_AVANT_USAGE, reponses);
    expect(r).toEqual({ ok: false, error: `Décris le problème pour : ${POINTS_AVANT_USAGE[0].libelle}.` });
  });

  it("un point sans réponse : refusé", () => {
    const r = evaluerInspection(POINTS_AVANT_USAGE, tousOk().slice(1));
    expect(r.ok).toBe(false);
  });

  it("clés des points uniques et lisibles", () => {
    const cles = POINTS_AVANT_USAGE.map((p) => p.cle);
    expect(new Set(cles).size).toBe(cles.length);
    for (const c of cles) expect(c).toMatch(/^[a-z0-9_]+$/);
  });
});

describe("enReparationSelon", () => {
  it("en réparation tant qu'un bon est ouvert", () => {
    expect(enReparationSelon(0)).toBe(false);
    expect(enReparationSelon(2)).toBe(true);
  });
});

describe("jeton du QR", () => {
  it("format base64url de 22 à 64 caractères", () => {
    expect(jetonValide("AbCdEfGhIjKlMnOpQrStUv")).toBe(true);
    expect(jetonValide("court")).toBe(false);
    expect(jetonValide("../../etc/passwd-xxxxxxxxxxxxx")).toBe(false);
    expect(jetonValide(null)).toBe(false);
  });

  it("lien vers la page connectée du terrain", () => {
    expect(lienMachine("https://exemple.test/", "AbCdEfGhIjKlMnOpQrStUv")).toBe("https://exemple.test/m/machine/AbCdEfGhIjKlMnOpQrStUv");
  });
});

describe("trouverMachineParJeton (page /m/machine)", () => {
  const MACHINES = [
    { id: "m1", organizationId: "org-a", jetonQr: "JetonDeLaMachineA_00001" },
    { id: "m2", organizationId: "org-b", jetonQr: "JetonDeLaMachineB_00002" },
  ];
  const appels: FiltreJeton[] = [];
  const chercher = async (w: FiltreJeton) => {
    appels.push(w);
    return MACHINES.find((m) => m.jetonQr === w.jetonQr && m.organizationId === w.organizationId) ?? null;
  };

  it("machine de l'organisation de la session : trouvée", async () => {
    expect((await trouverMachineParJeton("org-a", "JetonDeLaMachineA_00001", chercher))?.id).toBe("m1");
  });

  it("machine d'une AUTRE organisation : null (même 404 qu'un jeton inconnu)", async () => {
    expect(await trouverMachineParJeton("org-a", "JetonDeLaMachineB_00002", chercher)).toBeNull();
    expect(await trouverMachineParJeton("org-a", "JetonInconnuXXXXXXXXXXX", chercher)).toBeNull();
  });

  it("jeton mal formé ou organisation absente : null sans aller en base", async () => {
    appels.length = 0;
    expect(await trouverMachineParJeton("org-a", "x", chercher)).toBeNull();
    expect(await trouverMachineParJeton("", "JetonDeLaMachineA_00001", chercher)).toBeNull();
    expect(appels).toEqual([]);
  });

  it("le filtre porte toujours l'organisation de la session", async () => {
    appels.length = 0;
    await trouverMachineParJeton("org-b", "JetonDeLaMachineA_00001", chercher);
    expect(appels).toEqual([{ jetonQr: "JetonDeLaMachineA_00001", organizationId: "org-b" }]);
  });
});
