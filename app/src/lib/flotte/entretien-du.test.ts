import { describe, expect, it } from "vitest";
import { entretiensDus, intervallesDuVehicule, plusMois, type EntretienPourEcheance } from "./entretien-du";
import type { Intervalle } from "./reglages";

const IV: Record<string, Intervalle> = {
  huile: { libelle: "Changement d'huile", type: "HUILE", km: 8000 },
  antirouille: { libelle: "Antirouille", type: "ANTIROUILLE", avant: "11-15" },
  rappels_constructeur: { libelle: "Vérifier les rappels du constructeur", type: "AUTRE", mois: 12 },
  pile_traceur: { libelle: "Pile du traceur", type: "AUTRE", mois: 12 },
};
const V = { id: "v1", nom: "F-250", odometre: 60000, creeLe: new Date("2026-01-01T12:00:00Z") };
const e = (type: string, jour: string, extra: Partial<EntretienPourEcheance> = {}): EntretienPourEcheance => ({
  type,
  date: new Date(`${jour}T12:00:00Z`),
  odometre: null,
  ...extra,
});
const cles = (r: { cle: string }[]) => r.map((x) => x.cle).sort();

describe("plusMois", () => {
  it("ajoute des mois et ramène la fin de mois", () => {
    expect(plusMois("2025-12-01", 12)).toBe("2026-12-01");
    expect(plusMois("2026-01-31", 1)).toBe("2026-02-28");
    expect(plusMois("2026-11-15", 3)).toBe("2027-02-15");
  });
});

describe("entretiensDus : kilométrage", () => {
  const huile = { huile: IV.huile };
  it("dû quand dernier + km ≤ odomètre", () => {
    const r = entretiensDus(V, [e("HUILE", "2026-06-01", { odometre: 52000 })], huile, "2026-12-11");
    expect(r).toHaveLength(1);
    expect(r[0].sourceRef).toBe("entretien:v1:huile:km60000");
  });
  it("pas dû avant", () => {
    expect(entretiensDus({ ...V, odometre: 59999 }, [e("HUILE", "2026-06-01", { odometre: 52000 })], huile, "2026-12-11")).toEqual([]);
  });
  it("prochainKm inscrit au carnet a priorité", () => {
    const r = entretiensDus({ ...V, odometre: 57000 }, [e("HUILE", "2026-06-01", { odometre: 52000, prochainKm: 57000 })], huile, "2026-12-11");
    expect(r[0]?.sourceRef).toBe("entretien:v1:huile:km57000");
  });
  it("aucun entretien inscrit : pas de base, rien de dû", () => {
    expect(entretiensDus(V, [], huile, "2026-12-11")).toEqual([]);
  });
});

describe("entretiensDus : mois", () => {
  const mois = { rappels_constructeur: IV.rappels_constructeur, pile_traceur: IV.pile_traceur };
  it("dernière date + mois ≤ aujourd'hui", () => {
    const r = entretiensDus(V, [e("AUTRE", "2025-12-01", { description: "Vérifier les rappels du constructeur : aucun" })], mois, "2026-12-11");
    expect(r.map((x) => x.sourceRef)).toEqual(["entretien:v1:rappels_constructeur:d2026-12-01"]);
  });
  it("type partagé : l'entrée doit nommer l'intervalle (la pile du traceur n'est pas refermée par les rappels)", () => {
    const r = entretiensDus(V, [e("AUTRE", "2026-12-05", { description: "Rappels du constructeur vérifiés (rappels_constructeur)" })], mois, "2027-01-02");
    expect(cles(r)).toEqual(["pile_traceur"]);
    expect(r[0].sourceRef).toBe("entretien:v1:pile_traceur:d2027-01-01");
  });
  it("jamais inscrit : compte depuis l'ajout du véhicule", () => {
    expect(entretiensDus(V, [], mois, "2026-12-31")).toEqual([]);
    expect(cles(entretiensDus(V, [], mois, "2027-01-01"))).toEqual(["pile_traceur", "rappels_constructeur"]);
  });
});

describe("entretiensDus : date limite annuelle (avant)", () => {
  const anti = { antirouille: IV.antirouille };
  it("30 jours avant la limite : dû", () => {
    expect(entretiensDus(V, [], anti, "2026-10-15")).toEqual([]);
    const r = entretiensDus(V, [], anti, "2026-10-16");
    expect(r[0].sourceRef).toBe("entretien:v1:antirouille:s2026");
    expect(r[0].echeance).toBe("2026-11-15");
  });
  it("fait depuis le 1er juillet : rien", () => {
    expect(entretiensDus(V, [e("ANTIROUILLE", "2026-07-02")], anti, "2026-11-01")).toEqual([]);
  });
  it("fait la saison d'avant seulement : dû", () => {
    expect(entretiensDus(V, [e("ANTIROUILLE", "2026-06-30")], anti, "2026-11-01")).toHaveLength(1);
  });
  it("limite passée : toujours dû, même période (même sourceRef) jusqu'au 30 juin", () => {
    const octobre = entretiensDus(V, [], anti, "2026-10-20")[0];
    const mars = entretiensDus(V, [], anti, "2027-03-01")[0];
    expect(mars.sourceRef).toBe(octobre.sourceRef);
    expect(mars.raison).toMatch(/passée/);
    expect(entretiensDus(V, [], anti, "2027-07-01")).toEqual([]);
  });
});

describe("entretiensDus : pas de doublon", () => {
  it("même période = même sourceRef d'un jour à l'autre", () => {
    const hist = [e("HUILE", "2026-06-01", { odometre: 52000 }), e("AUTRE", "2025-12-01", { description: "Pile du traceur" })];
    const a = entretiensDus(V, hist, IV, "2026-12-11").map((x) => x.sourceRef).sort();
    const b = entretiensDus({ ...V, odometre: 60500 }, hist, IV, "2026-12-14").map((x) => x.sourceRef).sort();
    expect(b).toEqual(a);
    expect(new Set(a).size).toBe(a.length);
  });
  it("nouvel entretien inscrit → nouvelle période", () => {
    const avant = entretiensDus(V, [e("HUILE", "2026-06-01", { odometre: 52000 })], { huile: IV.huile }, "2026-12-11")[0].sourceRef;
    const apres = entretiensDus({ ...V, odometre: 68000 }, [e("HUILE", "2026-06-01", { odometre: 52000 }), e("HUILE", "2026-12-12", { odometre: 60000 })], { huile: IV.huile }, "2027-03-01")[0].sourceRef;
    expect(apres).not.toBe(avant);
    expect(apres).toBe("entretien:v1:huile:km68000");
  });
});

describe("intervallesDuVehicule", () => {
  it("surcharge km, retire avec null, garde le reste", () => {
    const r = intervallesDuVehicule(IV, { huile: { km: 5000 }, antirouille: null, pile_traceur: { desactive: true } });
    expect(r.huile).toEqual({ libelle: "Changement d'huile", type: "HUILE", km: 5000 });
    expect(r.antirouille).toBeUndefined();
    expect(r.pile_traceur).toBeUndefined();
    expect(r.rappels_constructeur).toEqual(IV.rappels_constructeur);
  });
  it("accepte avantMoisJour et ignore une surcharge invalide", () => {
    expect(intervallesDuVehicule(IV, { antirouille: { avantMoisJour: "10-31" } }).antirouille.avant).toBe("10-31");
    expect(intervallesDuVehicule(IV, "n'importe quoi")).toEqual(IV);
  });
});

describe("entretiensDus : heures moteur (machines, L9-04)", () => {
  const H = { moteur_heures: { libelle: "Entretien aux 250 h", type: "HUILE", heures: 250 } };
  const pelle = { id: "p1", nom: "Pelle", odometre: null, creeLe: new Date("2026-01-01T12:00:00Z") };
  it("pelle neuve à 240 h, intervalle de 250 h : dû (90 % atteint)", () => {
    const r = entretiensDus({ ...pelle, heuresMoteur: 240 }, [], H, "2026-12-22");
    expect(r).toHaveLength(1);
    expect(r[0].sourceRef).toBe("entretien:p1:moteur_heures:h250");
    expect(r[0].raison).toContain("90 % atteint");
    expect(r[0].echeance).toBeNull();
  });
  it("sous 90 % (224,9 h) : rien ; à 225 h : dû", () => {
    expect(entretiensDus({ ...pelle, heuresMoteur: 224.9 }, [], H, "2026-12-22")).toEqual([]);
    expect(entretiensDus({ ...pelle, heuresMoteur: 225 }, [], H, "2026-12-22")).toHaveLength(1);
  });
  it("compte depuis les heures du dernier entretien ; dépassé = même sourceRef", () => {
    const hist = [e("HUILE", "2026-08-01", { heuresMoteur: 250.5, description: "Entretien aux 250 h" })];
    expect(entretiensDus({ ...pelle, heuresMoteur: 470 }, hist, H, "2026-12-22")).toEqual([]);
    const a = entretiensDus({ ...pelle, heuresMoteur: 476 }, hist, H, "2026-12-22");
    const b = entretiensDus({ ...pelle, heuresMoteur: 512 }, hist, H, "2026-12-23");
    expect(a[0].sourceRef).toBe("entretien:p1:moteur_heures:h500.5");
    expect(b[0].sourceRef).toBe(a[0].sourceRef);
    expect(b[0].raison).toContain("dépassé");
  });
  it("dernier entretien sans heures inscrites : pas de base, rien de dû", () => {
    expect(entretiensDus({ ...pelle, heuresMoteur: 900 }, [e("HUILE", "2026-08-01")], H, "2026-12-22")).toEqual([]);
  });
  it("véhicule sans compteur d'heures (camion) : l'intervalle aux heures ne s'applique pas", () => {
    expect(entretiensDus({ ...V, heuresMoteur: null }, [], H, "2026-12-22")).toEqual([]);
  });
  it("surcharge du véhicule : ajoute un intervalle aux heures", () => {
    const r = intervallesDuVehicule(IV, { moteur_heures: { libelle: "Entretien aux 250 h", type: "HUILE", heures: 250 } });
    expect(r.moteur_heures).toEqual({ libelle: "Entretien aux 250 h", type: "HUILE", heures: 250 });
  });
});
