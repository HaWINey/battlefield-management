import { describe, expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import * as XLSX from "xlsx";
import { EcrivainZip } from "@/lib/export/zip";
import { classerSansIa } from "./classement";
import { estParasite, genreDe } from "./constantes";
import { controlerPiece } from "./controles";
import { calculerDevis, type DocumentDevis } from "./devis";
import { modePdf } from "./lecture";
import { lireTableur, nombre, reconnaitreColonnes } from "./tableur";
import { cheminSur, ouvrirZip, ZipRefuse } from "./zip";

const classeur = (feuilles: Record<string, unknown[][]>, type: "xlsx" | "csv" = "xlsx") => {
  const wb = XLSX.utils.book_new();
  for (const [n, r] of Object.entries(feuilles)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(r), n);
  return Buffer.from(XLSX.write(wb, { type: "buffer", bookType: type }));
};

describe("historique — types de fichiers", () => {
  it("accepte PDF, images, docx, tableurs et ZIP ; refuse le reste avec une raison", () => {
    expect(genreDe("S-102.PDF")).toEqual({ genre: "pdf", mime: "application/pdf" });
    expect(genreDe("photo.heic")).toMatchObject({ genre: "image" });
    expect(genreDe("prix.ods")).toMatchObject({ genre: "tableur" });
    expect(genreDe("lot.zip")).toMatchObject({ genre: "zip" });
    expect(genreDe("vieux.doc")).toMatchObject({ refus: expect.stringContaining(".docx") });
    expect(genreDe("a.exe")).toMatchObject({ refus: expect.stringContaining(".exe") });
    expect(genreDe("sansext")).toMatchObject({ refus: expect.stringContaining("sans extension") });
  });
  it("fichiers parasites ignorés", () => {
    expect(estParasite("__MACOSX/a/._b.pdf")).toBe(true);
    expect(estParasite("dossier/.DS_Store")).toBe(true);
    expect(estParasite("dossier/S-1.pdf")).toBe(false);
  });
});

describe("historique — classement sans IA", () => {
  it("nom, dossier et mots-clés ; doute → INCONNU", () => {
    expect(classerSansIa("S-2024-012.pdf", "Soumissions 2024/S-2024-012.pdf", null)).toBe("SOUMISSION");
    expect(classerSansIa("scan001.pdf", null, "FACTURE no 4471 Vendu à : Entreprise test SKU 12345 quantité livrée")).toBe("FACTURE_FOURNISSEUR");
    expect(classerSansIa("semaine 12.xlsx", "Feuilles de temps/semaine 12.xlsx", null)).toBe("RAPPORT");
    expect(classerSansIa("img_0001.jpg", null, null)).toBe("INCONNU");
    expect(classerSansIa("document.pdf", null, "soumission … facture … ")).toBe("INCONNU");
  });
});

describe("historique — tableurs lus en code (aucun appel IA)", () => {
  it("colonnes reconnues : lignes, totaux, escompte négatif, titres de section ignorés", () => {
    const f = lireTableur(classeur({
      Soumission: [
        ["Entreprise test inc."],
        [],
        ["Description", "Qté", "Unité", "Prix unitaire", "Montant"],
        ["Pavé uni posé", 400, "pi²", 12.5, 5000],
        ["Préparation du terrain"],
        ["Excavation", 1, "forfait", "1 200,00 $", ""],
        ["Escompte fidélité", "", "", "", -200],
        ["Sous-total", "", "", "", 6000],
        ["TPS", "", "", "", 300],
        ["TVQ", "", "", "", 598.5],
        ["Total", "", "", "", 6898.5],
      ],
    }));
    expect(f).toHaveLength(1);
    expect(f[0].colonnes).not.toBeNull();
    expect(f[0].lignes).toEqual([
      { description: "Pavé uni posé", quantite: 400, unite: "pi²", prixUnitaire: 12.5, montant: 5000 },
      { description: "Excavation", quantite: 1, unite: "forfait", prixUnitaire: 1200, montant: 1200 },
      { description: "Escompte fidélité", quantite: null, unite: null, prixUnitaire: null, montant: -200 },
    ]);
    expect(f[0].totaux).toEqual({ sousTotal: 6000, tps: 300, tvq: 598.5, total: 6898.5 });
    expect(controlerPiece(f[0].lignes, f[0].totaux).map((a) => a.code)).toEqual(["MONTANT_NEGATIF"]);
  });
  it("CSV accepté ; colonnes introuvables → feuille signalée pour l'IA (H2)", () => {
    expect(lireTableur(classeur({ a: [["Item", "Price"], ["Bordure", 3]] }, "csv"))[0].lignes).toHaveLength(1);
    const inconnue = lireTableur(classeur({ notes: [["Client", "Ville"], ["X", "Québec"]] }));
    expect(inconnue[0].colonnes).toBeNull();
    expect(reconnaitreColonnes([["Client", "Ville"]])).toBeNull();
  });
  it("CSV en UTF-8 (avec BOM) ou Windows-1252 : accents conservés", () => {
    const utf8 = Buffer.from("\uFEFFDescription;Montant\nPavé uni;10\n", "utf8");
    const ansi = Buffer.from("Description;Montant\nPavé uni;10\n", "latin1");
    expect(lireTableur(utf8)[0].lignes[0].description).toBe("Pavé uni");
    expect(lireTableur(ansi)[0].lignes[0].description).toBe("Pavé uni");
  });
  it("nombres : formats québécois et anglais, négatifs entre parenthèses", () => {
    expect(nombre("1 234,56 $")).toBe(1234.56);
    expect(nombre("1,234.56")).toBe(1234.56);
    expect(nombre("(50,00)")).toBe(-50);
    expect(nombre("abc")).toBeNull();
    expect(nombre("")).toBeNull();
  });
});

describe("historique — contrôles en code", () => {
  it("somme, quantité × prix, taxes, total, dates : alertes, jamais rejet", () => {
    const a = controlerPiece(
      [{ quantite: 2, prixUnitaire: 10, montant: 25 }, { quantite: null, prixUnitaire: null, montant: 100 }],
      { sousTotal: 200, tps: 5, tvq: 9.975, total: 300, date: new Date("2099-01-01") },
      new Date("2026-11-20"),
    ).map((x) => x.code);
    expect(a).toEqual(["SOMME_LIGNES", "LIGNE_QTE_PRIX", "TPS", "TVQ", "TOTAL", "DATE_FUTURE"]);
    expect(controlerPiece([{ quantite: 1, prixUnitaire: 100, montant: 100 }], { sousTotal: 100, tps: 5, tvq: 9.98, total: 114.98 })).toEqual([]);
  });
});

describe("historique — lecture des PDF", () => {
  it("pages numérisées = moins de 50 caractères", () => {
    expect(modePdf([300, 800])).toEqual({ lecture: "PDF_TEXTE", pagesSansTexte: 0 });
    expect(modePdf([0, 12])).toEqual({ lecture: "PDF_NUMERISE", pagesSansTexte: 2 });
    expect(modePdf([300, 0, 2])).toEqual({ lecture: "PDF_MIXTE", pagesSansTexte: 2 });
  });
});

describe("historique — devis", () => {
  const doc = (p: Partial<DocumentDevis>): DocumentDevis => ({ statut: "LU", lecture: "PDF_TEXTE", pages: 2, pagesSansTexte: 0, typeDetecte: "SOUMISSION", taille: 1, ...p });
  it("pages texte et vision, doublons, refus, tableurs en code, plus de 30 pages, vision plafonnée à 10", () => {
    const d = calculerDevis([
      doc({}),
      doc({ lecture: "PDF_NUMERISE", pages: 14, pagesSansTexte: 14 }),
      doc({ lecture: "PDF_MIXTE", pages: 40, pagesSansTexte: 5, typeDetecte: "FACTURE_FOURNISSEUR" }),
      doc({ lecture: "IMAGE", pages: 1, pagesSansTexte: 1, typeDetecte: "INCONNU" }),
      doc({ lecture: "TABLEUR", pages: 1 }),
      doc({ statut: "A_REVISER", lecture: "TABLEUR", pages: 1 }),
      doc({ statut: "DOUBLON" }),
      doc({ statut: "REFUSE", lecture: null, pages: null }),
    ], { pagesUtilisees: 900, pagesLimite: 1000, coutUtiliseUsd: 29.9, budgetUsd: 30 });
    expect(d).toMatchObject({ fichiers: 8, doublons: 1, refuses: 1, enCode: 1, aAnalyser: 5, aChoisir: 1 });
    expect(d.pagesTexte).toBe(2 + 0 + 25 + 0 + 1);
    expect(d.pagesVision).toBe(10 + 5 + 1);
    expect(d.pagesIa).toBe(44);
    expect(d.pagesTotal).toBe(2 + 14 + 40 + 1 + 1 + 1);
    expect(d.coutEstimeUsd).toBeCloseTo(27 * 0.004 + 16 * 0.007 + 0.002, 2);
    expect(d.pagesRestantes).toBe(100);
    expect(d.budgetRestantUsd).toBe(0.1);
    expect(d.depasse).toBe(true);
    expect(d.parType.FACTURE_FOURNISSEUR).toBe(1);
  });
  it("sans limite (Exemple) : jamais dépassé", () => {
    const d = calculerDevis([doc({ pages: 5000 })], { pagesUtilisees: 0, pagesLimite: null, coutUtiliseUsd: 0, budgetUsd: null });
    expect(d).toMatchObject({ pagesRestantes: null, budgetRestantUsd: null, depasse: false });
  });
});

describe("historique — ZIP", () => {
  it("chemins qui sortent du dossier refusés", () => {
    expect(cheminSur("a/./b/c.pdf")).toBe("a/b/c.pdf");
    expect(cheminSur("a\\b.pdf")).toBe("a/b.pdf");
    expect(cheminSur("../x.pdf")).toBeNull();
    expect(cheminSur("a/../../x.pdf")).toBeNull();
    expect(cheminSur("/etc/passwd")).toBeNull();
    expect(cheminSur("C:/x.pdf")).toBeNull();
  });
  it("entrées lues, parasites ignorés, nombre de fichiers plafonné", async () => {
    const d = await mkdtemp(path.join(os.tmpdir(), "historique-zip-"));
    try {
      const z = await EcrivainZip.ouvrir(path.join(d, "a.zip"));
      await z.ajouterTampon("Soumissions/S-1.csv", "Description,Montant\nA,10\n");
      await z.ajouterTampon("__MACOSX/Soumissions/._S-1.csv", "x");
      await z.ajouterTampon("Soumissions/S-2.csv", "Description,Montant\nB,20\n");
      await z.fermer();
      const c = await ouvrirZip(path.join(d, "a.zip"));
      expect(c.entrees.map((e) => e.chemin)).toEqual(["Soumissions/S-1.csv", "Soumissions/S-2.csv"]);
      expect((await c.entrees[1].lire()).toString()).toContain("B,20");
      await expect(ouvrirZip(path.join(d, "a.zip"), { fichiers: 1, octets: 1e9 })).rejects.toBeInstanceOf(ZipRefuse);
      await expect(ouvrirZip(path.join(d, "a.zip"), { fichiers: 10, octets: 10 })).rejects.toThrow(/décompressé/);
    } finally {
      await rm(d, { recursive: true, force: true });
    }
  });
});
