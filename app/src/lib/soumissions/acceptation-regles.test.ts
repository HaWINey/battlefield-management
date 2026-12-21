import { describe, expect, it } from "vitest";
import { instantSignaturePapier, modeSignatureDevis, notePhotoContratPapier, optionsAcceptees, prixASigner } from "./acceptation-regles";

const regulier = { sousTotal: 1000, tps: 50, tvq: 99.75, total: 1149.75 };
// 10 % de rabais : 900 $ avant taxes → 45 + 89,78 = 1034,78 $
const offre = { type: "POURCENTAGE" as const, valeur: 10 };

describe("prixASigner (L2A-28)", () => {
  it("rabais en cours (ou dans la grâce) : les DEUX montants sont acceptés, le client signe celui qu'il voit", () => {
    const avec = prixASigner(regulier, { ...offre, etat: "EN_COURS" }, 1034.78);
    expect(avec).toEqual({ ok: true, totaux: { sousTotal: 900, tps: 45, tvq: 89.78, total: 1034.78 }, rabaisHt: 100 });
    // Décompte du navigateur fini pendant la grâce du serveur : le client voit le prix régulier → signé au prix régulier.
    const sans = prixASigner(regulier, { ...offre, etat: "EN_COURS" }, 1149.75);
    expect(sans).toEqual({ ok: true, totaux: regulier, rabaisHt: 0 });
  });

  it("sans total envoyé : rabais appliqué s'il est en cours (comportement d'avant)", () => {
    expect(prixASigner(regulier, { ...offre, etat: "EN_COURS" }, undefined)).toMatchObject({ ok: true, rabaisHt: 100 });
    expect(prixASigner(regulier, null, undefined)).toEqual({ ok: true, totaux: regulier, rabaisHt: 0 });
  });

  it("rabais terminé : seul le prix régulier passe, l'autre est refusé avec le bon total", () => {
    expect(prixASigner(regulier, { ...offre, etat: "TERMINEE" }, 1149.75)).toEqual({ ok: true, totaux: regulier, rabaisHt: 0 });
    expect(prixASigner(regulier, { ...offre, etat: "TERMINEE" }, 1034.78)).toEqual({ ok: false, totalServeur: 1149.75, rabaisTermine: true });
  });

  it("montant inconnu : refusé", () => {
    expect(prixASigner(regulier, null, 999)).toEqual({ ok: false, totalServeur: 1149.75, rabaisTermine: false });
  });
});

describe("optionsAcceptees (L2A-26)", () => {
  it("devis simple : rien à choisir, signé en entier", () => {
    expect(optionsAcceptees([{ id: "l1", description: "Travaux de pavage", montant: 1000 }], null, undefined)).toEqual({ ok: true, optionsRetenues: null, totauxChoisis: null });
  });

  const choix = [
    { id: "a", description: "Option 1 — Pavé standard", montant: 1000, role: "CHOIX" as const, groupe: "pave" },
    { id: "b", description: "Option 2 — Pavé haut de gamme", montant: 2000, role: "CHOIX" as const, groupe: "pave" },
  ];

  it("soumission à options sans choix : refusée (jamais devinée)", () => {
    expect(optionsAcceptees(choix, null, undefined)).toMatchObject({ ok: false, aChoisir: true });
  });

  it("choix retenu : montants recalculés au serveur", () => {
    const r = optionsAcceptees(choix, null, ["a"]);
    expect(r).toEqual({ ok: true, optionsRetenues: [{ id: "a", description: "Option 1 — Pavé standard", montant: 1000 }], totauxChoisis: { sousTotal: 1000, tps: 50, tvq: 99.75, total: 1149.75 } });
  });
});

describe("instantSignaturePapier", () => {
  const maintenant = new Date("2026-12-16T20:00:00Z"); // 15 h à Québec
  it("date passée : midi, heure de Québec", () => {
    expect(instantSignaturePapier("2026-12-10", maintenant)?.toISOString()).toBe("2026-12-10T17:00:00.000Z");
    expect(instantSignaturePapier("2026-07-10", maintenant)?.toISOString()).toBe("2026-07-10T16:00:00.000Z");
  });
  it("aujourd'hui avant midi, ou sans date : maintenant", () => {
    const matin = new Date("2026-12-16T14:00:00Z"); // 9 h à Québec
    expect(instantSignaturePapier("2026-12-16", matin)).toBe(matin);
    expect(instantSignaturePapier(null, matin)).toBe(matin);
  });
  it("date future ou invalide : refusée", () => {
    expect(instantSignaturePapier("2026-12-17", maintenant)).toBeNull();
    expect(instantSignaturePapier("2026-02-31", maintenant)).toBeNull();
    expect(instantSignaturePapier("16/12/2026", maintenant)).toBeNull();
  });
});

describe("modeSignatureDevis (L4-14)", () => {
  const signe = new Date("2026-12-10T17:00:00Z");
  it("signature tracée = en ligne ; sans image = papier ; pas signée = null", () => {
    expect(modeSignatureDevis({ signedAt: signe, signaturePath: "signature-x.png" })).toBe("en_ligne");
    expect(modeSignatureDevis({ signedAt: signe, signaturePath: null })).toBe("papier");
    expect(modeSignatureDevis({ signedAt: null, signaturePath: null })).toBeNull();
  });
  it("note de la photo du contrat papier", () => {
    expect(notePhotoContratPapier("SOU-2026-0123")).toBe("Contrat signé sur papier — SOU-2026-0123");
  });
});
