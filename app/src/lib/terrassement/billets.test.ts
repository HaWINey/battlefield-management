import { describe, expect, it } from "vitest";
import {
  billetDepuisLecture, billetsCandidats, billetsSansBordereau, ecartRapprochement, ligneEnTonnes, normaliserBillet, proposerRapprochement, totauxParMateriau,
  type BilletPur,
} from "./billets";

const b = (o: Partial<BilletPur> & { id: string }): BilletPur => ({ date: "2026-12-10", vendorId: "v1", materiau: "MG-20", tonnes: 10, m3: null, sens: "ENTRANT", statut: "CONFIRME", billId: null, ...o });

describe("normaliserBillet", () => {
  it("date requise et valide ; sens connu ; quantités positives (virgule permise)", () => {
    expect(normaliserBillet({}).ok).toBe(false);
    expect(normaliserBillet({ date: "2026-13-01" }).ok).toBe(false);
    expect(normaliserBillet({ date: "2026-12-10", sens: "AILLEURS" }).ok).toBe(false);
    expect(normaliserBillet({ date: "2026-12-10", tonnes: -1 }).ok).toBe(false);
    expect(normaliserBillet({ date: "2026-12-10", tonnes: "24,6", m3: "" })).toEqual({ ok: true, b: expect.objectContaining({ tonnes: 24.6, m3: null, sens: "ENTRANT" }) });
  });
  it("garde la base pour les champs absents ; vide efface", () => {
    const n = normaliserBillet({ date: "2026-12-10", numero: "B-1", materiau: "Roc" });
    if (!n.ok) throw new Error("attendu ok");
    expect(normaliserBillet({ materiau: "" }, n.b)).toEqual({ ok: true, b: expect.objectContaining({ date: "2026-12-10", numero: "B-1", materiau: null }) });
  });
});

describe("totauxParMateriau", () => {
  it("somme par matériau (sans tenir compte de la casse) et par sens, triée par tonnes", () => {
    const t = totauxParMateriau([
      b({ id: "1", tonnes: 10.25 }), b({ id: "2", materiau: "mg-20", tonnes: 5.5 }), b({ id: "3", materiau: "Terre", sens: "SORTANT", tonnes: 30, m3: 18 }),
      b({ id: "4", materiau: null, tonnes: null }),
    ]);
    expect(t).toEqual([
      { materiau: "Terre", sens: "SORTANT", nb: 1, tonnes: 30, m3: 18 },
      { materiau: "MG-20", sens: "ENTRANT", nb: 2, tonnes: 15.75, m3: 0 },
      { materiau: "Sans matériau", sens: "ENTRANT", nb: 1, tonnes: 0, m3: 0 },
    ]);
  });
});

describe("sols contaminés", () => {
  it("un billet sortant sans bordereau est signalé seulement si le projet a des sols contaminés", () => {
    const l = [b({ id: "1", sens: "SORTANT" }), b({ id: "2", sens: "SORTANT", bordereauTraces: "TQ-9" }), b({ id: "3" })];
    expect(billetsSansBordereau(l, true)).toEqual(["1"]);
    expect(billetsSansBordereau(l, false)).toEqual([]);
  });
});

describe("rapprochement", () => {
  const facture = { vendorId: "v1", date: "2026-12-15", lignes: [{ description: "MG-20 (tonnes)", quantite: 20 }, { description: "Transport", quantite: 1 }] };

  it("candidats : même fournisseur, non rattachés, dans les 45 jours avant la facture", () => {
    const c = billetsCandidats(facture, [
      b({ id: "ok1", date: "2026-12-14" }), b({ id: "ok2", date: "2026-11-01" }), b({ id: "vieux", date: "2026-10-30" }), b({ id: "apres", date: "2026-12-16" }),
      b({ id: "autre", vendorId: "v2" }), b({ id: "deja", billId: "f9", statut: "RAPPROCHE" }),
    ]);
    expect(c.map((x) => x.id)).toEqual(["ok2", "ok1"]);
  });
  it("écart : tonnes facturées (lignes en tonnes) moins tonnes des billets ; signalé au-delà de 0,5 t et 2 %", () => {
    const p = proposerRapprochement(facture, [b({ id: "1", tonnes: 9.9 }), b({ id: "2", tonnes: 10 })]);
    expect(p).toMatchObject({ billetIds: ["1", "2"], tonnesBillets: 19.9, tonnesFacturees: 20, ecartTonnes: 0.1, ecartSignale: false });
    const q = ecartRapprochement(facture, [b({ id: "1", tonnes: 15 })]);
    expect(q).toMatchObject({ ecartTonnes: 5, ecartPourcent: 33.3, ecartSignale: true });
  });
  it("aucune ligne en tonnes : écart non calculable, jamais signalé", () => {
    const p = ecartRapprochement({ ...facture, lignes: [{ description: "Transport à l'heure", quantite: 8 }] }, [b({ id: "1" })]);
    expect(p).toMatchObject({ tonnesFacturees: null, ecartTonnes: null, ecartSignale: false });
  });
  it("reconnaît l'unité en tonnes dans la description", () => {
    for (const d of ["Pierre 0-3/4 tonnes", "MG-20 t", "Remblai (tm)", "Sable — tonne métrique"]) expect(ligneEnTonnes(d), d).toBe(true);
    for (const d of ["Matériaux divers", "Transport", "Terre (m3)"]) expect(ligneEnTonnes(d), d).toBe(false);
  });
});

describe("billetDepuisLecture (Scanner)", () => {
  it("reprend n°, date, matériau et tonnes de la ligne en tonnes, jamais un montant", () => {
    const { entree, lecture } = billetDepuisLecture({
      fournisseur: "Carrière X", date: "2026-12-12", numeroPiece: "P-778",
      lignes: [{ description: "Frais d'environnement", quantite: 1, prixUnitaire: 5, montant: 5 } as never, { description: "MG-20 tonnes", quantite: 22.4, montant: 400 } as never],
    });
    expect(entree).toEqual({ date: "2026-12-12", numero: "P-778", materiau: "MG-20 tonnes", tonnes: 22.4 });
    expect(JSON.stringify(lecture)).not.toContain("montant");
    expect(JSON.stringify(lecture)).not.toContain("400");
  });
  it("sans ligne en tonnes : matériau de la 1re ligne, tonnes vides ; date illisible ignorée", () => {
    const { entree } = billetDepuisLecture({ date: "12/12/2026", lignes: [{ description: "Terre", quantite: 3 }] });
    expect(entree).toEqual({ numero: null, materiau: "Terre", tonnes: null });
  });
});
