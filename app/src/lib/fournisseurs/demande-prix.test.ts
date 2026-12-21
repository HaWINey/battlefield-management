import { describe, it, expect, beforeAll } from "vitest";
import { courrielDemandePrix, lireReponse, signerDemande, verifierDemande, lienReponse } from "./demande-prix";

const ARTICLES = [
  { materialId: "m1", code: "PIERRE_034", nom: "Pierre 0-¾ net", unite: "tonne", quantite: 15.5 },
  { materialId: "m2", code: "POUSSIERE", nom: "Poussière de pierre", unite: "tonne" },
];
import { expediteurDepuis } from "@/lib/partenaires/gabarits";
import { IDENTITE_OPERATRICE } from "@/lib/organisation/identites.test.data";

const IDENTITE = expediteurDepuis(IDENTITE_OPERATRICE, { adressePostale: "1 rue X, Québec" });

describe("Demande de prix aux fournisseurs (R53)", () => {
  beforeAll(() => { process.env.AUTH_SECRET = "secret-essai"; });
  it("lien signé : vérifié pour son id seulement", () => {
    const s = signerDemande("abc");
    expect(verifierDemande("abc", s)).toBe(true);
    expect(verifierDemande("abd", s)).toBe(false);
    expect(verifierDemande("abc", "")).toBe(false);
    expect(lienReponse("abc")).toMatch(/\/fournisseur\/prix\/abc\/[0-9a-f]{24}$/);
  });
  it("courriel : liste, quantités, bouton, signé l'admin, pied légal, AUCUN prix de Exemple", () => {
    const c = courrielDemandePrix({ fournisseur: "Carrière X", contactNom: null, articles: ARTICLES, adresseLivraison: "Lévis", dateSouhaitee: "2026-11-20", message: null, lien: "https://x/l", identite: IDENTITE, lienDesabonnement: "https://x/d" });
    expect(c.html).toContain("Pierre 0-¾ net");
    expect(c.html).toContain("15,5 tonne");
    expect(c.html).toContain("prix par tonne");
    expect(c.html).toContain("Inscrire mes prix");
    expect(c.html).toContain("Alex Admin");
    expect(c.html).toContain("https://x/d");
    expect(c.html).toContain("Lévis");
    expect(c.html).not.toMatch(/\d+[,.]\d{2}\s*\$/);
  });
  it("réponse : prix valides seulement pour les matériaux demandés, virgule acceptée, livraison lue", () => {
    const r = lireReponse({ prix_m1: "21,50", prix_m2: "", prix_zz: "5", fraisFixe: "140", capaciteTonnes: "20", delaiJours: "2.4", note: " ok " }, ARTICLES);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.reponse.prix).toEqual({ m1: { prix: 21.5, note: null } });
    expect(r.reponse.livraison).toMatchObject({ fraisFixe: 140, capaciteTonnes: 20, delaiJours: 2, fraisParTonne: null });
    expect(r.reponse.note).toBe("ok");
  });
  it("réponse vide refusée ; fichier seul accepté", () => {
    expect(lireReponse({}, ARTICLES).ok).toBe(false);
    expect(lireReponse({ prix_m1: "-3" }, ARTICLES).ok).toBe(false);
    expect(lireReponse({ _fichier: "1" }, ARTICLES).ok).toBe(true);
  });
});
