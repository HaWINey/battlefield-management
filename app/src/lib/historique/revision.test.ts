/** Révision de l'historique (lot H3) : fonctions pures. Données inventées. */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  alertesApresCorrection, alertesDe, champsCorriges, chaineFiltres, conditionFiltres, correctionSchema, estSansAlerte, ligneDeAlerte, nombreFr,
  parserFiltres, quasiDoublonOuvert, quasiDoublons, texteNombre, unitesDe,
} from "./revision";
import { FEATURES, fonctionDeAction } from "@/lib/acces/fonctions";

const piece = { sousTotal: 5800, tps: 290, tvq: 578.55, total: 6668.55, date: "2024-05-14" };
const ligne = (quantite: number, prixUnitaire: number, montant: number, confiance: number | null = 0.9) => ({ quantite, prixUnitaire, montant, nature: "MAIN_OEUVRE", confiance });

describe("saisie française", () => {
  it("nombres : virgule, espaces, symbole $, vide, illisible", () => {
    expect(nombreFr("1 234,50")).toBe(1234.5);
    expect(nombreFr("12,50 $")).toBe(12.5);
    expect(nombreFr("-3.2")).toBe(-3.2);
    expect(nombreFr("")).toBeNull();
    expect(nombreFr("douze")).toBeNaN();
    expect(texteNombre(12.5)).toBe("12,5");
    expect(texteNombre(null)).toBe("");
  });
  it("unité saisie : gardée brute, normalisée en code (inconnue → null)", () => {
    expect(unitesDe("pi²")).toEqual({ uniteBrute: "pi²", unite: "pi2" });
    expect(unitesDe("bidule")).toEqual({ uniteBrute: "bidule", unite: null });
  });
});

describe("alertes après correction", () => {
  it("totaux corrigés : l'alerte de somme disparaît ; l'alerte d'extraction reste", () => {
    const anciennes = [
      { code: "SOMME_LIGNES", message: "La somme des lignes ne balance pas." },
      { code: "LU_SUR_IMAGE", message: "Lu en partie sur une image." },
      { code: "DATE_ILLISIBLE", message: "Date illisible." },
      { code: "CONFIANCE_BASSE", message: "Peu lisible." },
    ];
    const r = alertesApresCorrection(anciennes, piece, [ligne(400, 12.5, 5000), ligne(80, 10, 800)], new Date("2026-11-20"));
    expect(r.map((a) => a.code)).toEqual(["LU_SUR_IMAGE"]);
  });
  it("une erreur restante est recalculée en code (ligne et somme) ; ligne peu lisible non touchée = confiance basse", () => {
    const r = alertesApresCorrection([], piece, [ligne(400, 12.5, 4000, 0.3), ligne(80, 10, 800)], new Date("2026-11-20"));
    expect(r.map((a) => a.code).sort()).toEqual(["CONFIANCE_BASSE", "LIGNE_QTE_PRIX", "SOMME_LIGNES"]);
    expect(ligneDeAlerte(r.find((a) => a.code === "LIGNE_QTE_PRIX")!)).toBe(0);
  });
  it("lecture des alertes JSON : seulement les { code, message } bien formés", () => {
    expect(alertesDe([{ code: "TPS", message: "x" }, { code: 3 }, null, "texte"])).toEqual([{ code: "TPS", message: "x" }]);
    expect(alertesDe(null)).toEqual([]);
  });
  it("trace des corrections : champs changés par rapport à la valeur extraite", () => {
    const origine = { description: "Pavé uni", quantite: 400, unite: "pi²", prixUnitaire: 12.5, montant: 5000 };
    expect(champsCorriges(origine, { description: "Pavé uni", quantite: 400, uniteBrute: "pi²", prixUnitaire: 12.5, montant: 5000 })).toEqual([]);
    expect(champsCorriges(origine, { description: "Pavé uni posé", quantite: 420, uniteBrute: "pi²", prixUnitaire: 12.5, montant: 5250 })).toEqual(["description", "quantite", "montant"]);
    expect(champsCorriges(null, { description: "x", quantite: 1, uniteBrute: null, prixUnitaire: 1, montant: 1 })).toEqual([]);
  });
});

describe("schéma de correction (entrée du serveur)", () => {
  const base = {
    documentId: "d1", version: "2026-11-20T00:00:00.000Z", observations: [],
    pieces: [{
      id: "p1", typeDocument: "SOUMISSION", date: "2024-05-14", numero: "S-31", ville: "Lévis", region: "g6v", typeSoumission: null, categorie: "PAVAGE",
      sousTotal: 5800, tps: 290, tvq: 578.55, total: 6668.55, acompte: null, issue: "GAGNEE", fournisseur: null,
      lignes: [{ description: "Pavé uni", quantite: 400, unite: "pi²", prixUnitaire: 12.5, montant: 5000, nature: "MAIN_OEUVRE", categorie: null, groupe: null, heures: null, taux: null }],
    }],
  };
  it("accepte une correction valide (région en majuscules)", () => {
    const r = correctionSchema.parse(base);
    expect(r.pieces[0].region).toBe("G6V");
  });
  it("Loi 25 : refuse un code postal complet ; refuse une nature inconnue et une clé de trop dans les nombres", () => {
    expect(correctionSchema.safeParse({ ...base, pieces: [{ ...base.pieces[0], region: "G6V 4Z2" }] }).success).toBe(false);
    expect(correctionSchema.safeParse({ ...base, pieces: [{ ...base.pieces[0], lignes: [{ ...base.pieces[0].lignes[0], nature: "PRIX" }] }] }).success).toBe(false);
    expect(correctionSchema.safeParse({ ...base, pieces: [{ ...base.pieces[0], total: Number.NaN }] }).success).toBe(false);
  });
});

describe("validation en lot : documents sans alerte", () => {
  const ok = { statut: "A_REVISER", nbAlertes: 0, confiance: 0.92, aRevoir: false, versionDeId: null, nbPieces: 1 };
  it("seulement à réviser, sans alerte, confiance haute, non marqué, avec une pièce, sans version douteuse", () => {
    expect(estSansAlerte(ok)).toBe(true);
    expect(estSansAlerte({ ...ok, confiance: null })).toBe(true); // lu en code (tableur)
    expect(estSansAlerte({ ...ok, nbAlertes: 1 })).toBe(false);
    expect(estSansAlerte({ ...ok, confiance: 0.5 })).toBe(false);
    expect(estSansAlerte({ ...ok, aRevoir: true })).toBe(false);
    expect(estSansAlerte({ ...ok, statut: "VALIDE" })).toBe(false);
    expect(estSansAlerte({ ...ok, nbPieces: 0 })).toBe(false);
    expect(estSansAlerte({ ...ok, versionDeId: "x" })).toBe(false);
    expect(estSansAlerte(ok, true)).toBe(false);
  });
});

describe("quasi-doublons (versions d'une même soumission)", () => {
  const p = (documentId: string, numero: string | null, date: string | null, total: number | null, ville: string | null, typeDocument = "SOUMISSION") =>
    ({ documentId, typeDocument, numero, date: date ? new Date(date) : null, total, ville });
  it("même numéro, ou même ville + date à 3 jours + total à 1 % ; les factures ne comptent pas", () => {
    const g = quasiDoublons([
      p("a", "S-0031", "2024-05-14", 6668.55, "Lévis"),
      p("b", "s 31", "2024-06-01", 7000, "Québec"),
      p("c", null, "2024-05-16", 6700, "levis"),
      p("d", null, "2024-05-30", 6700, "Lévis"),
      p("e", "S-0031", "2024-05-14", 6668.55, "Lévis", "FACTURE_FOURNISSEUR"),
    ]);
    expect([...(g.get("a") ?? [])].sort()).toEqual(["b", "c"]);
    expect(g.has("d")).toBe(false);
    expect(g.has("e")).toBe(false);
  });
  it("réglé quand l'un est marqué comme ancienne version de l'autre", () => {
    const groupe = new Set(["b"]);
    expect(quasiDoublonOuvert("a", groupe, new Map([["a", null], ["b", null]]))).toBe(true);
    expect(quasiDoublonOuvert("a", groupe, new Map([["a", null], ["b", "a"]]))).toBe(false);
    expect(quasiDoublonOuvert("a", groupe, new Map([["a", "b"], ["b", null]]))).toBe(false);
    expect(quasiDoublonOuvert("a", undefined, new Map())).toBe(false);
  });
});

describe("file de révision : filtres", () => {
  it("lecture et réécriture des filtres (valeurs inconnues ignorées)", () => {
    const f = parserFiltres({ etat: "valide", type: "SOUMISSION", alertes: "avec", confiance: "basse", lot: "clot1234abcd", page: "2" });
    expect(f).toEqual({ etat: "valide", type: "SOUMISSION", alertes: "avec", confiance: "basse", lot: "clot1234abcd" });
    expect(chaineFiltres(f)).toBe("?etat=valide&type=SOUMISSION&alertes=avec&confiance=basse&lot=clot1234abcd");
    expect(parserFiltres({ etat: "n'importe", type: "DROP TABLE", lot: "../x" })).toEqual({ etat: "a_traiter", type: null, alertes: null, confiance: null, lot: null });
    expect(chaineFiltres(parserFiltres({}))).toBe("");
  });
  it("condition Prisma : toujours l'organisation, l'état et les filtres", () => {
    const w = conditionFiltres("org_a", parserFiltres({ etat: "a_revoir", alertes: "sans", confiance: "basse" }));
    expect(w.AND).toEqual([{ organizationId: "org_a" }, { statut: "A_REVISER", aRevoir: true }, { nbAlertes: 0 }, { confiance: { lt: 0.7 } }]);
  });
});

describe("accès : lecture seule et suppression", () => {
  it("fonction retirée = lecture seule ; la suppression des données n'est pas rattachée à la fonction (Loi 25)", () => {
    expect(FEATURES.import_historique.lectureSeuleSiDesactive).toBe(true);
    expect(fonctionDeAction("historique.decider")).toBe("import_historique");
    expect(fonctionDeAction("historique.corriger")).toBe("import_historique");
    expect(fonctionDeAction("historique.validerLot")).toBe("import_historique");
    expect(fonctionDeAction("historique-donnees.supprimerTout")).toBeNull();
  });
  it("les actions de suppression sont bien dans le domaine « historique-donnees » (jamais « historique.supprimer… »)", () => {
    const src = readFileSync(path.join(__dirname, "../../app/(app)/estimations/historique/actions-donnees.ts"), "utf8");
    const noms = [...src.matchAll(/nom: "([^"]+)"/g)].map((m) => m[1]);
    expect(noms.length).toBe(3);
    for (const n of noms) expect(n.startsWith("historique-donnees.")).toBe(true);
  });
});
