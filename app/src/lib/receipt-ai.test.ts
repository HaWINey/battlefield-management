import { describe, expect, it } from "vitest";
import { lireMontant, normaliserHeure, normaliserLecture, normaliserModePaiement, promptLecture, resoudreDate } from "./receipt-ai";

const AUJ = "2026-12-17";
const lire = (p: Record<string, unknown>) => normaliserLecture(p, { aujourdhui: AUJ, modele: "anthropic/claude-opus-5.5" });

describe("lecture de reçu — heure", () => {
  it("convertit en HH:MM sur 24 h", () => {
    expect(normaliserHeure("2:35 PM")).toBe("14:35");
    expect(normaliserHeure("2:35 p.m.")).toBe("14:35");
    expect(normaliserHeure("12:05 AM")).toBe("00:05");
    expect(normaliserHeure("12:40 PM")).toBe("12:40");
    expect(normaliserHeure("9h05")).toBe("09:05");
    expect(normaliserHeure("14:35:12")).toBe("14:35");
    expect(normaliserHeure("14h")).toBe("14:00");
  });
  it("refuse ce qui n'est pas une heure", () => {
    expect(normaliserHeure("25:10")).toBeNull();
    expect(normaliserHeure("13:00 PM")).toBeNull();
    expect(normaliserHeure("14")).toBeNull();
    expect(normaliserHeure("")).toBeNull();
    expect(normaliserHeure(null)).toBeNull();
  });
  it("heure illisible → null et confiance basse", () => {
    const l = lire({ fournisseur: "Rona", total: 10, heure: "vers midi" });
    expect(l.heure).toBeNull();
    expect(l.confiances.heure).toBeLessThan(70);
  });
});

describe("lecture de reçu — montants", () => {
  it("lit les montants écrits en texte", () => {
    expect(lireMontant("1 234,56 $")).toBe(1234.56);
    expect(lireMontant("1,234.56")).toBe(1234.56);
    expect(lireMontant("1.234,56")).toBe(1234.56);
    expect(lireMontant("(12.50)")).toBe(-12.5);
    expect(lireMontant("12.50-")).toBe(-12.5);
    expect(lireMontant("-3,10")).toBe(-3.1);
    expect(lireMontant("abc")).toBeNull();
    expect(lireMontant(12.346)).toBe(12.35);
  });
  it("garde les taxes réelles et complète le sous-total manquant", () => {
    const l = lire({ fournisseur: "Rona", total: "114,98", tps: "5,00", tvq: "9,98", sousTotal: null });
    expect(l.sousTotal).toBe(100);
    expect(l.tps).toBe(5);
    expect(l.tvq).toBe(9.98);
  });
  it("total seul → TPS/TVQ déduites du total", () => {
    const l = lire({ fournisseur: "Rona", total: 114.98, description: "vis" });
    expect(l.sousTotal).toBe(100);
    expect(l.tps).toBe(5);
    expect(l.tvq).toBe(9.98);
    expect(l.description).toContain("déduites du total");
  });
  it("remboursement → montants en négatif, lignes comprises", () => {
    const l = lire({
      fournisseur: "Home Depot", remboursement: true, sousTotal: 100, tps: 5, tvq: 9.98, total: 114.98,
      lignes: [{ description: "Retour scie", quantite: 1, prixUnitaire: 100, montant: 100 }],
    });
    expect([l.sousTotal, l.tps, l.tvq, l.total]).toEqual([-100, -5, -9.98, -114.98]);
    expect(l.lignes[0].montant).toBe(-100);
  });
});

describe("lecture de reçu — lignes", () => {
  it("normalise les lignes ; montant calculé si absent ; ligne sans montant ignorée", () => {
    const l = lire({
      fournisseur: "BMR", sousTotal: 64.5, tps: 3.23, tvq: 6.43, total: 74.16,
      lignes: [
        { description: "Gypse 5/8", quantite: "3", prixUnitaire: "18,50", montant: "55,50", categorie: "Matériaux & Fournitures" },
        { description: "Vis", quantite: 2, prixUnitaire: 4.5, categorie: "inconnue" },
        { description: "Note", quantite: null },
        "n'importe quoi",
      ],
    });
    expect(l.lignes).toEqual([
      { description: "Gypse 5/8", quantite: 3, prixUnitaire: 18.5, montant: 55.5, categorie: "Matériaux & Fournitures" },
      { description: "Vis", quantite: 2, prixUnitaire: 4.5, montant: 9, categorie: "Autre / Divers" },
    ]);
  });
  it("lignes absentes → tableau vide", () => {
    expect(lire({ fournisseur: "X", total: 5 }).lignes).toEqual([]);
  });
});

describe("lecture de reçu — catégorie et confiances", () => {
  it("catégorie inconnue → « Autre / Divers » ; casse ignorée ; véhicule repéré", () => {
    expect(lire({ categorie: "Épicerie fine", total: 1 }).categorie).toBe("Autre / Divers");
    expect(lire({ total: 1 }).categorie).toBe("Autre / Divers");
    const l = lire({ categorie: "essence & carburant", total: 1 });
    expect(l.categorie).toBe("Essence & Carburant");
    expect(l.vehiculeSuggere).toBe(true);
  });
  it("confiances hors bornes ramenées entre 0 et 100, champs inconnus ignorés", () => {
    const l = lire({ total: 1, confiance: 140, confiances: { total: -5, date: "85", fournisseur: "abc", inconnu: 50 } });
    expect(l.confiance).toBe(100);
    expect(l.confiances).toEqual({ total: 0, date: 85 });
  });
});

describe("lecture de reçu — date", () => {
  it("date ambiguë → la plus récente non future, confiance baissée", () => {
    expect(resoudreDate(null, "03/04/26", AUJ)).toEqual({ date: "2026-04-03", ambigue: true });
    // 12/11/26 : 12 nov. ou 11 déc. → 11 déc. (plus récente, passée)
    expect(resoudreDate(null, "12/11/26", AUJ)).toEqual({ date: "2026-12-11", ambigue: true });
    // 11/20/2026 : seul MM/JJ est valide
    expect(resoudreDate(null, "11/20/2026", AUJ)).toEqual({ date: "2026-11-20", ambigue: false });
    const l = lire({ total: 1, date: "2026-03-04", dateImprimee: "03/04/26", confiances: { date: 95 } });
    expect(l.date).toBe("2026-04-03");
    expect(l.confiances.date).toBeLessThanOrEqual(60);
  });
  it("date ISO future du modèle → inversion jour/mois si elle est passée", () => {
    expect(resoudreDate("2026-12-20", null, AUJ)).toEqual({ date: "2026-12-20", ambigue: false }); // 20e mois impossible
    expect(resoudreDate("2026-12-05", null, "2026-06-01")).toEqual({ date: "2026-05-12", ambigue: true });
    expect(resoudreDate("pas une date", "", AUJ)).toEqual({ date: null, ambigue: false });
  });
});

describe("lecture de reçu — nouveaux champs", () => {
  it("remplit toute la lecture ; rien d'inventé", () => {
    const l = lire({
      fournisseur: " Patrick Morin ", date: "2026-12-10", heure: "2:35 PM", numeroPiece: "F-12345", bonCommande: "PO 88",
      chantierIndique: "123 rue des Érables", adresseFournisseur: "Québec", numeroTps: "123456789 RT0001",
      numeroTvq: "1234567890 TQ0001", modePaiement: "Visa", carteFin: "**** **** **** 4821", sousTotal: 100, tps: 5,
      tvq: 9.98, total: 114.98, litres: "42,5", conditions: "Net 30",
    });
    expect(l).toMatchObject({
      fournisseur: "Patrick Morin", heure: "14:35", numeroPiece: "F-12345", bonCommande: "PO 88",
      chantierIndique: "123 rue des Érables", numeroTps: "123456789 RT0001", modePaiement: "CREDIT", carteFin: "4821",
      litres: 42.5, conditions: "Net 30", echeance: "2027-01-09", aPayer: false, modele: "anthropic/claude-opus-5.5",
    });
    const vide = lire({ total: 5 });
    expect(vide).toMatchObject({
      fournisseur: null, date: null, heure: null, numeroPiece: null, bonCommande: null, chantierIndique: null,
      adresseFournisseur: null, numeroTps: null, numeroTvq: null, modePaiement: null, carteFin: null, aPayer: false,
      echeance: null, conditions: null, litres: null,
    });
  });
  it("mode de paiement : porté au compte → facture à payer", () => {
    expect(normaliserModePaiement("Interac")).toBe("DEBIT");
    expect(normaliserModePaiement("Argent comptant")).toBe("COMPTANT");
    expect(normaliserModePaiement("Chèque")).toBe("CHEQUE");
    expect(normaliserModePaiement("bitcoin")).toBeNull();
    const l = lire({ total: 10, modePaiement: "Porté au compte" });
    expect(l.modePaiement).toBe("COMPTE");
    expect(l.aPayer).toBe(true);
  });
  it("carte : moins de 4 chiffres → null ; « null » en texte → null", () => {
    expect(lire({ total: 1, carteFin: "12" }).carteFin).toBeNull();
    expect(lire({ total: 1, fournisseur: "null", numeroPiece: "N/A" })).toMatchObject({ fournisseur: null, numeroPiece: null });
  });
});

describe("lecture de reçu — montant payé par carte (coupon)", () => {
  it("garde le total de la facture et le montant du coupon à part", () => {
    const l = lire({ fournisseur: "Patrick Morin", total: "402,40", tps: 17.5, tvq: 34.91, montantPayeCarte: "202,40 $", carteFin: "4821" });
    expect(l.total).toBe(402.4);
    expect(l.montantPayeCarte).toBe(202.4);
    expect(l.carteFin).toBe("4821");
  });
  it("absent, illisible ou zéro → null", () => {
    expect(lire({ total: 10 }).montantPayeCarte).toBeNull();
    expect(lire({ total: 10, montantPayeCarte: "N/A" }).montantPayeCarte).toBeNull();
    expect(lire({ total: 10, montantPayeCarte: 0 }).montantPayeCarte).toBeNull();
  });
  it("remboursement : le coupon passe en négatif comme le total", () => {
    const l = lire({ total: 20, montantPayeCarte: 20, remboursement: true });
    expect(l.total).toBe(-20);
    expect(l.montantPayeCarte).toBe(-20);
  });
  it("la consigne demande le coupon sans jamais remplacer le total", () => {
    expect(promptLecture(AUJ)).toContain("montantPayeCarte");
  });
});
