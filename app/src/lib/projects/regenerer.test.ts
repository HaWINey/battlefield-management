import { describe, expect, it } from "vitest";
import { Prisma } from "@prisma/client";
import { diffPlan } from "./regenerer";
import type { AchatPlan, PlanDemarrage, TachePlan } from "./plan";

/** Module 16 (R12) — diff du plan recalculé contre l'état de la base, par `sourceRef`. */
const D = (n: number) => new Prisma.Decimal(n);
const j = (s: string) => new Date(`${s}T00:00:00.000Z`);

const achat = (sourceRef: string, quantite: number, o: Partial<AchatPlan> = {}): AchatPlan => ({
  sourceRef, materialId: sourceRef.slice(4), description: sourceRef.slice(4), quantite, unite: "pi²", vendorId: "V", vendorNom: "Céramique X", prixUnitaire: 4, prixDate: null,
  montant: quantite * 4, dateRequise: "2026-11-02", dateCommandeAuPlusTard: "2026-10-27", mode: "RAMASSAGE", tacheRef: null, ...o,
});
const tachePlan = (sourceRef: string, o: Partial<TachePlan> = {}): TachePlan => ({
  sourceRef, origine: "AUTO_ESTIMATION", nom: sourceRef, libelleClient: null, visibleClient: true, debut: "2026-11-02", fin: "2026-11-02", dureeJours: 1, isMilestone: false, option: 1,
  workTaskCode: null, heures: null, quantite: null, unite: null, sousTraitantId: null, ...o,
});
const plan = (p: Partial<PlanDemarrage>): PlanDemarrage => ({ dateDebut: "2026-11-02", dateFin: "2026-11-02", joursOuvrables: 1, taches: [], dependances: [], achats: [], equipements: [], todos: [], deroulement: [], avertissements: [], ...p });
const ligneBase = (id: string, sourceRef: string | null, quantite: number, o: Record<string, unknown> = {}) => ({
  id, sourceRef, origine: "AUTO_ESTIMATION", modifieManuellement: false, description: sourceRef?.slice(4) ?? id, quantite: D(quantite), statut: "A_ACHETER",
  dateRequise: j("2026-11-02"), dateCommandeAuPlusTard: j("2026-10-27"), vendorId: "V", ...o,
});

describe("R12 — diffPlan", () => {
  const p = plan({ achats: [achat("mat:CERAMIQUE", 150), achat("mat:COLLE", 9)] });
  const etat = {
    taches: [],
    equipements: [],
    todos: [],
    achats: [
      ligneBase("a1", "mat:CERAMIQUE", 100), // AUTO, non modifiée : passe à 150
      ligneBase("a2", "mat:JOINT", 3, { statut: "COMMANDE" }), // disparue mais commandée : gardée + avertissement
      ligneBase("a3", null, 2, { origine: "MANUEL", description: "Vis" }), // manuelle : intacte
      ligneBase("a4", "mat:COLLE", 5, { modifieManuellement: true }), // modifiée à la main : intacte malgré 9 prévus
      ligneBase("a5", "mat:VIEUX", 4), // disparue, pas commandée : annulée
    ],
  };
  const d = diffPlan(p, etat);

  it("ligne AUTO non modifiée → nouvelle quantité (+50 pi²)", () => {
    expect(d.lignes).toContainEqual({ type: "ACHAT", action: "MODIFIER", libelle: "CERAMIQUE", detail: "100 → 150 pi²" });
    expect(d.ops).toContainEqual(expect.objectContaining({ op: "achat~", id: "a1" }));
  });
  it("ligne COMMANDE disparue : gardée, avertissement « article commandé qui n'est plus prévu »", () => {
    expect(d.lignes).toContainEqual({ type: "ACHAT", action: "GARDER", libelle: "JOINT", detail: "article commandé qui n'est plus prévu" });
    expect(d.avertissements.join(" ")).toMatch(/Article commandé qui n'est plus prévu : « JOINT »/);
    expect(d.ops.some((o) => "id" in o && o.id === "a2")).toBe(false);
  });
  it("ligne manuelle et ligne modifiée à la main : intactes", () => {
    expect(d.ops.some((o) => "id" in o && (o.id === "a3" || o.id === "a4"))).toBe(false);
    expect(d.lignes.some((l) => l.libelle === "Vis" || l.libelle === "COLLE")).toBe(false);
  });
  it("ligne disparue non commandée → ANNULER ; compteurs", () => {
    expect(d.ops).toContainEqual({ op: "achat-", id: "a5" });
    expect([d.ajouts, d.modifications, d.annulations]).toEqual([0, 1, 1]);
  });
  it("quantité changée d'un article déjà commandé : avertissement, pas de modification", () => {
    const x = diffPlan(plan({ achats: [achat("mat:CERAMIQUE", 150)] }), { ...etat, achats: [ligneBase("a1", "mat:CERAMIQUE", 100, { statut: "COMMANDE" })] });
    expect(x.ops).toEqual([]);
    expect(x.avertissements[0]).toMatch(/déjà commandé \(100 pi²\) : il en faut maintenant 150 pi²/);
  });
  it("tâches : nouvelle ajoutée, modifiée recalculée, terminée ou modifiée à la main intacte, commencée disparue gardée", () => {
    const base = { origine: "AUTO_ESTIMATION", modifieManuellement: false, dureeJours: 1, termineeLe: null, progression: 0, heuresPrevues: null, quantitePrevue: null, dateDebut: j("2026-11-02"), dateFin: j("2026-11-02") };
    const x = diffPlan(plan({ taches: [tachePlan("1:A", { fin: "2026-11-03" }), tachePlan("1:B"), tachePlan("1:C", { fin: "2026-11-05" }), tachePlan("1:D")] }), {
      achats: [], equipements: [], todos: [],
      taches: [
        { ...base, id: "t1", sourceRef: "1:A", nom: "1:A" },
        { ...base, id: "t3", sourceRef: "1:C", nom: "1:C", termineeLe: new Date() },
        { ...base, id: "t4", sourceRef: "1:D", nom: "autre nom", modifieManuellement: true },
        { ...base, id: "t5", sourceRef: "1:E", nom: "1:E", progression: 40 },
        { ...base, id: "t6", sourceRef: "1:F", nom: "1:F" },
        { ...base, id: "t7", sourceRef: null, nom: "Manuelle", origine: "MANUEL" },
      ],
    });
    expect(x.ops.map((o) => [o.op, "id" in o ? o.id : null])).toEqual([["tache~", "t1"], ["tache+", null], ["tache-", "t6"]]);
    expect(x.avertissements.join(" ")).toMatch(/Tâche commencée qui n'est plus prévue : « 1:E »/);
  });
});
