import { describe, it, expect } from "vitest";
import { estFicheProduit, lireFichePatrickMorin, produitUtile } from "./patrick-morin";
import { lireListePrix, lireMontant } from "./import-liste";

const ld = (o: object) => `<script type="application/ld+json">${JSON.stringify(o)}</script>`;
const produit = {
  "@context": "https://schema.org", "@type": "Product", name: "Gypse régulier 1/2&nbsp;po 4 x 8 pi", sku: "1234567",
  image: "https://patrickmorin.com/media/catalog/product/g/y/gypse.jpg?width=798", category: "MATERIAUX", brand: { "@type": "Brand", name: "CGC" },
  offers: { "@type": "Offer", url: "https://patrickmorin.com/fr/gypse-regulier-1234567", price: "17.49", priceCurrency: "CAD", availability: "https://schema.org/InStock" },
};

describe("Patrick Morin", () => {
  it("fiches produits seulement (robots.txt respecté)", () => {
    expect(estFicheProduit("https://patrickmorin.com/fr/meche-a-gypse-1916227")).toBe(true);
    expect(estFicheProduit("https://patrickmorin.com/fr/materiaux-de-construction")).toBe(false);
    expect(estFicheProduit("https://patrickmorin.com/catalog/product/view/id/12")).toBe(false);
    expect(estFicheProduit("https://exemple.com/fr/gypse-1234567")).toBe(false);
  });
  it("catalogue partiel : produits utiles à Exemple seulement", () => {
    expect(produitUtile("https://patrickmorin.com/fr/gypse-regulier-1-2-po-1234567")).toBe(true);
    expect(produitUtile("https://patrickmorin.com/fr/robinet-de-cuisine-7654321")).toBe(true);
    expect(produitUtile("https://patrickmorin.com/fr/sapin-de-noel-artificiel-1111111")).toBe(false);
  });
  it("lit le bloc Product : prix, marque, catégorie, disponibilité", () => {
    const f = lireFichePatrickMorin(`<html>${ld({ "@type": "BreadcrumbList" })}${ld(produit)}</html>`, "u")!;
    expect(f).toMatchObject({ sku: "1234567", nomProduit: "Gypse régulier 1/2 po 4 x 8 pi", marque: "CGC", prix: 17.49, enSpecial: false, disponible: true });
    expect(f.imageUrl).toBe("https://patrickmorin.com/media/catalog/product/g/y/gypse.jpg");
  });
  it("prix régulier lu dans le bloc principal seulement (pas dans les produits suggérés)", () => {
    const special = { ...produit, offers: { ...produit.offers, price: "3.39" } };
    const html = `${ld(special)}<div class="product-info-main"><span data-price-amount="3.39" data-price-type="finalPrice"></span><span data-price-amount="6.79" data-price-type="oldPrice"></span></div>`;
    expect(lireFichePatrickMorin(html, "u")).toMatchObject({ prix: 3.39, prixRegulier: 6.79, enSpecial: true });
    const suggere = `${ld(produit)}<div class="product-info-main">rien</div>${"x".repeat(20000)}<span data-price-amount="99" data-price-type="oldPrice"></span>`;
    expect(lireFichePatrickMorin(suggere, "u")).toMatchObject({ prixRegulier: null, enSpecial: false });
  });
  it("offre groupée (vendu au pied…) : prix de la sous-offre", () => {
    const agg = { ...produit, offers: { "@type": "AggregateOffer", priceCurrency: "CAD", offers: [{ "@type": "Offer", price: "2.99", availability: "https://schema.org/InStock" }] } };
    expect(lireFichePatrickMorin(ld(agg), "u")).toMatchObject({ prix: 2.99, disponible: true });
  });
  it("page sans produit → null", () => {
    expect(lireFichePatrickMorin("<html>rien</html>", "u")).toBeNull();
  });
});

describe("Import d'une liste de prix (compte entrepreneur)", () => {
  it("montants québécois et anglais", () => {
    expect(lireMontant("1 234,56 $")).toBe(1234.56);
    expect(lireMontant("1,234.56")).toBe(1234.56);
    expect(lireMontant("17,49")).toBe(17.49);
    expect(lireMontant("")).toBeNull();
    expect(lireMontant("gratuit")).toBeNull();
  });
  it("colonnes reconnues par leur titre, dans n'importe quel ordre, ligne de titres décalée", () => {
    const csv = "Compte Pro Exemple\nPrix,Description,No article,Unité\n17.49,Gypse 1/2 4x8,123,feuille\n,Ligne sans prix,124,\n9.99,Vis à gypse,125,boîte\n";
    const r = lireListePrix(csv);
    expect(r.erreur).toBeUndefined();
    expect(r.lignes).toEqual([
      { sku: "123", nomProduit: "Gypse 1/2 4x8", prix: 17.49, uniteVente: "feuille", marque: null, categorie: null },
      { sku: "125", nomProduit: "Vis à gypse", prix: 9.99, uniteVente: "boîte", marque: null, categorie: null },
    ]);
    expect(r.ignorees).toBe(1);
  });
  it("sans code produit : code stable tiré du nom ; colonnes manquantes : message clair", () => {
    expect(lireListePrix("Produit,Prix\nPlanche 2x4 8 pi,4.25\n").lignes[0].sku).toBe("nom:planche-2x4-8-pi");
    expect(lireListePrix("A,B\n1,2\n").erreur).toMatch(/Colonnes introuvables/);
  });
});
