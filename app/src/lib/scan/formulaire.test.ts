import { describe, expect, it } from "vitest";
import {
  champsDouteux,
  deduireTaxes,
  doitSonder,
  formulaireInitial,
  fusionnerFile,
  nouvellePart,
  partsDepuisLignes,
  problemesFormulaire,
  resteARepartir,
  suivantAValider,
  totalFormulaire,
  versValidation,
  SONDAGE_MAX_MS,
  type FormulaireRecu,
} from "./formulaire";
import type { LectureRecu, RecuScanVue } from "./types";

const CATEGORIES = [
  { label: "Matériaux & Fournitures", numero: "5000" },
  { label: "Sous-traitance", numero: "5100" },
  { label: "Essence & Carburant", numero: "6100" },
  { label: "Autre / Divers", numero: "6900" },
];
const CTX = { aujourdhui: "2026-12-17", categories: CATEGORIES, banques: [{ id: "b1" }, { id: "b2" }], projets: [{ id: "p1" }, { id: "p2" }], vehicules: [{ id: "v1" }] };

function lecture(l: Partial<LectureRecu> = {}): LectureRecu {
  return {
    fournisseur: "RONA #123", date: "2026-12-15", heure: "14:05", sousTotal: 100, tps: 5, tvq: 9.98, pourboire: null, total: 114.98,
    categorie: "Matériaux & Fournitures", description: "Bois", confiance: 92, confiances: {}, vehiculeSuggere: false, numeroPiece: "F-1",
    bonCommande: null, chantierIndique: null, adresseFournisseur: null, numeroTps: null, numeroTvq: null, modePaiement: "CREDIT",
    carteFin: "1234", aPayer: false, echeance: null, conditions: null, litres: null, lignes: [], modele: "x", ...l,
  };
}

function vue(v: Partial<RecuScanVue> = {}): RecuScanVue {
  return {
    id: "r1", statut: "LU", origine: "BUREAU", documentId: "d1", nomFichier: "recu.jpg", estImage: true, soumisParNom: "L'admin",
    creeLe: "2026-12-17T15:00:00.000Z", projetIndiqueId: null, noteTerrain: null, lecture: lecture(), controles: [], suggestions: null,
    erreur: null, expenseId: null, billId: null, numeroCree: null, sur: false, ...v,
  };
}

describe("formulaire du scanner : état initial", () => {
  it("reprend la lecture, le fournisseur reconnu, le compte et la transaction unique", () => {
    const f = formulaireInitial(
      vue({
        suggestions: {
          fournisseur: { vendorId: "ven", nom: "Rona", correspondance: "ALIAS", categorieHabituelle: null, compteBanqueHabituelId: "b1", projetHabituelId: "p2" },
          doublons: [],
          transactions: [{ transactionId: "t1", date: "2026-12-15", description: "RONA", montant: -114.98, compteBanqueId: "b2", compteNom: "Visa", unique: true }],
          compteBanqueId: "b2",
          projets: [{ projectId: "p1", nom: "Chantier A", raison: "adresse" }],
        },
      }),
      CTX,
    );
    expect(f).toMatchObject({ mode: "PAYEE", fournisseur: "Rona", date: "2026-12-15", heure: "14:05", sousTotal: "100", tps: "5", tvq: "9.98", compteBanqueId: "b2", transactionId: "t1", relier: true, projectId: "p1", numeroPiece: "F-1" });
    expect(totalFormulaire(f)).toBe(114.98);
  });

  it("projet indiqué par le terrain d'abord ; facture à payer = échéance lue ou date + 30 j", () => {
    const f = formulaireInitial(vue({ projetIndiqueId: "p2", lecture: lecture({ aPayer: true, echeance: null }) }), CTX);
    expect(f.projectId).toBe("p2");
    expect(f.mode).toBe("A_PAYER");
    expect(f.echeance).toBe("2027-01-14");
    expect(formulaireInitial(vue({ lecture: lecture({ modePaiement: "COMPTE", echeance: "2027-01-01" }) }), CTX).echeance).toBe("2027-01-01");
  });

  it("saisie à la main : date du jour, 1re catégorie, 1er compte", () => {
    const f = formulaireInitial(null, CTX);
    expect(f).toMatchObject({ date: "2026-12-17", categorie: "Matériaux & Fournitures", compteBanqueId: "b1", sousTotal: "", projectId: "" });
  });

  it("total seul lu : mis en sous-total, taxes à 0 (à déduire à l'écran)", () => {
    const f = formulaireInitial(vue({ lecture: lecture({ sousTotal: null, tps: null, tvq: null, total: 50 }) }), CTX);
    expect(f).toMatchObject({ sousTotal: "50", tps: "0", tvq: "0" });
  });
});

describe("formulaire du scanner : contrôles locaux", () => {
  const base = (): FormulaireRecu => formulaireInitial(vue(), CTX);

  it("projet exigé pour Matériaux sauf frais généraux", () => {
    const f = base();
    expect(problemesFormulaire(f, CATEGORIES).join(" ")).toMatch(/projet est requis/);
    expect(problemesFormulaire({ ...f, fraisGeneraux: true }, CATEGORIES)).toEqual([]);
    expect(problemesFormulaire({ ...f, projectId: "p1" }, CATEGORIES)).toEqual([]);
    expect(problemesFormulaire({ ...f, categorie: "Autre / Divers" }, CATEGORIES)).toEqual([]);
  });

  it("échéance requise en mode à payer, heure au bon format", () => {
    const f = { ...base(), projectId: "p1" };
    expect(problemesFormulaire({ ...f, mode: "A_PAYER", echeance: "" }, CATEGORIES).join(" ")).toMatch(/échéance est requise/);
    expect(problemesFormulaire({ ...f, heure: "25:00" }, CATEGORIES).join(" ")).toMatch(/HH:MM/);
  });

  it("répartition qui ne balance pas, puis qui balance", () => {
    const f = { ...base(), fraisGeneraux: true, repartition: [nouvellePart({ categorie: "Autre / Divers", montant: "60" }), nouvellePart({ categorie: "Essence & Carburant", montant: "30" })] };
    expect(resteARepartir(f)).toBe(10);
    expect(problemesFormulaire(f, CATEGORIES).join(" ")).toMatch(/ne balance pas/);
    f.repartition[1].montant = "40";
    expect(problemesFormulaire(f, CATEGORIES)).toEqual([]);
  });
});

describe("formulaire du scanner : répartition depuis les lignes lues", () => {
  it("regroupe par catégorie et met l'écart d'arrondi sur la plus grosse part", () => {
    const parts = partsDepuisLignes(
      [
        { description: "2x4", quantite: 10, prixUnitaire: 5, montant: 50, categorie: "Matériaux & Fournitures" },
        { description: "Vis", quantite: 1, prixUnitaire: 9.99, montant: 9.99, categorie: "Matériaux & Fournitures" },
        { description: "Essence", quantite: null, prixUnitaire: null, montant: 40, categorie: "Essence & Carburant" },
        { description: "Inconnu", quantite: null, prixUnitaire: null, montant: 0, categorie: null },
      ],
      { categorieDefaut: "Autre / Divers", projectId: "p1", aRepartir: 100, categories: CATEGORIES.map((c) => c.label) },
    );
    expect(parts.map((p) => [p.categorie, p.montant, p.projectId])).toEqual([
      ["Matériaux & Fournitures", "60", "p1"],
      ["Essence & Carburant", "40", "p1"],
    ]);
    expect(parts[0].description).toBe("2x4, Vis");
  });
});

describe("formulaire du scanner : envoi", () => {
  it("n'envoie la répartition qu'à partir de 2 parts, et le relevé seulement en mode payé coché", () => {
    const f = { ...formulaireInitial(vue(), CTX), projectId: "p1", transactionId: "t1", relier: true };
    const v = versValidation(f, { recuScanId: "r1", documentId: "d1", confirmerDoublon: false });
    expect(v).toMatchObject({ recuScanId: "r1", documentId: null, repartition: [], transactionId: "t1", compteBanqueId: "b1", sousTotal: 100, echeance: null });
    const a = versValidation({ ...f, mode: "A_PAYER", echeance: "2027-01-10" }, { recuScanId: null, documentId: "d1", confirmerDoublon: true });
    expect(a).toMatchObject({ compteBanqueId: null, transactionId: null, echeance: "2027-01-10", documentId: "d1", confirmerDoublon: true });
    expect(versValidation({ ...f, fraisGeneraux: true }, { recuScanId: "r1", documentId: null, confirmerDoublon: false }).projectId).toBeNull();
  });

  it("déduit les taxes d'un total TTC", () => {
    expect(deduireTaxes(114.98)).toEqual({ ht: 100, tps: 5, tvq: 9.98 });
  });

  it("champs douteux : la gravité la plus forte gagne", () => {
    const r = champsDouteux([
      { code: "CONFIANCE", gravite: "avertissement", champs: ["total"], message: "a" },
      { code: "SOMME", gravite: "erreur", champs: ["total", "tps"], message: "b" },
    ]);
    expect(r.total).toEqual({ gravite: "erreur", messages: ["a", "b"] });
    expect(r.tps?.gravite).toBe("erreur");
  });
});

describe("file du scanner : sondage", () => {
  it("fusionne sans changer l'ordre et sonde tant qu'un reçu est en lecture, 3 min au plus", () => {
    const file = [vue({ id: "a", statut: "A_LIRE" }), vue({ id: "b" })];
    const f2 = fusionnerFile(file, [vue({ id: "a", statut: "LU" }), vue({ id: "c", statut: "A_LIRE" })]);
    expect(f2.map((v) => `${v.id}:${v.statut}`)).toEqual(["a:LU", "b:LU", "c:A_LIRE"]);
    expect(doitSonder(f2, 0, 1000)).toBe(true);
    expect(doitSonder(f2, 0, SONDAGE_MAX_MS)).toBe(false);
    expect(doitSonder(file.slice(1), 0, 1000)).toBe(false);
  });

  it("passe au reçu lu suivant, en bouclant", () => {
    const file = [vue({ id: "a" }), vue({ id: "b", statut: "A_LIRE" }), vue({ id: "c" })];
    expect(suivantAValider(file, "a")?.id).toBe("c");
    expect(suivantAValider(file, "c")?.id).toBe("a");
    expect(suivantAValider([vue({ id: "a" })], "a")).toBeNull();
  });
});

describe("dépôt en lot", () => {
  it("découpe en paquets de 3 et refuse les mauvais fichiers avec une raison", async () => {
    const { decouperEnPaquets, raisonRefusFichier, vueProvisoire } = await import("./formulaire");
    expect(decouperEnPaquets([1, 2, 3, 4, 5, 6, 7], 3)).toEqual([[1, 2, 3], [4, 5, 6], [7]]);
    expect(decouperEnPaquets([], 3)).toEqual([]);
    expect(raisonRefusFichier({ name: "a.jpg", type: "image/jpeg", size: 1000 })).toBeNull();
    expect(raisonRefusFichier({ name: "a.PDF", type: "", size: 1000 })).toBeNull();
    expect(raisonRefusFichier({ name: "a.docx", type: "application/msword", size: 1000 })).toMatch(/photo ou PDF/);
    expect(raisonRefusFichier({ name: "a.jpg", type: "image/jpeg", size: 30 * 1024 * 1024 })).toMatch(/Trop gros/);
    expect(vueProvisoire({ id: "x", documentId: "d", nomFichier: "a.jpg", estImage: true, creeLe: "2026-12-17T00:00:00Z" }).statut).toBe("A_LIRE");
  });
});
