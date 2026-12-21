/**
 * Module 13 R23 / T13.9 : chaque gabarit PDF et courriel
 *  - pour Exemple : forme canonique IDENTIQUE à celle d'avant la passe (empreintes-operatrice.json, produites par
 *    rendu-gabarits.test-helper.tsx sur le code de `main` au commit 6619117 ; soumission PDF/DOCX/courriel IA mis à jour le 2026-11-21 : gabarit « ultime », signature en ligne, modalités de paiement ;
 *    facture et devis simples mis à jour le 2026-11-27 : en-tête de l'entreprise au lieu de « Battlefield Management ») ;
 *  - pour une organisation de test : aucun « Exemple » ni aucune valeur de Exemple.
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import EMPREINTES_AVANT from "./empreintes-operatrice.json";
import { CHAINES_OPERATRICE, IDENTITE_FICTIVE, IDENTITE_OPERATRICE, PARAMETRES_OPERATRICE } from "@/lib/organisation/identites.test.data";
import { identiteDepuis } from "@/lib/organisation/identite";
import { BRANDKIT_OPERATEUR } from "./marque";
import { empreintes, rendreGabarits, textePdf } from "./rendu-gabarits.test-helper";

describe("gabarits de Exemple identiques à avant le module 13", () => {
  it("22 gabarits (PDF, DOCX, courriels, textos, infolettre 3 × 4)", async () => {
    expect(await empreintes(IDENTITE_OPERATRICE)).toEqual(EMPREINTES_AVANT);
  }, 60_000);
});

describe("organisation de test : aucune mention de Exemple (R23)", () => {
  it("chaque gabarit rendu", async () => {
    const r = await rendreGabarits(IDENTITE_FICTIVE);
    expect(Object.keys(r).length).toBe(Object.keys(EMPREINTES_AVANT).length);
    for (const [nom, { texte }] of Object.entries(r)) {
      expect(texte, nom).not.toMatch(/\bOperatrice\b|\bROSE\b|logo|#d04c6c|#b23a58/);
      for (const c of CHAINES_OPERATRICE) expect(texte, `${nom} : « ${c} »`).not.toContain(c);
    }
    expect(r["soumission.pdf"].texte).toContain("Toitures Test");
    expect(r["soumission.courriel"].texte).toContain("background:#225588");
    expect(r["infolettre.classique.clients"].texte).toContain("#225588");
    expect(r["infolettre.classique.clients"].texte).toContain(">Toitures Test</span>"); // sans logo déposé : le nom
    expect(r["fournisseur.demande-prix"].texte).toContain("background:#163a5f");
  }, 60_000);

  it("facture et devis simples : en-tête de l'entreprise, jamais la plateforme", async () => {
    const { renderToBuffer } = await import("@react-pdf/renderer");
    const { InvoicePdf } = await import("@/lib/pdf/invoice-pdf");
    const { QuotePdf } = await import("@/lib/pdf/quote-pdf");
    const { entreprisePdfDepuis } = await import("@/lib/pdf/entreprise-pdf");
    const base = {
      numero: "FAC-1", date: "15 nov. 2026", dateEcheance: null, dateValidite: null, clientName: "Julie", clientAddress: null, clientCity: null, clientEmail: null, clientPhone: null,
      projectName: null, lignes: [], sousTotal: 0, tps: 0, tvq: 0, total: 0, paye: 0, solde: 0, notes: null,
    };
    const texte = async (el: unknown) => textePdf(Buffer.from(await renderToBuffer(el as never)));

    // Organisation de test : son nom, aucune valeur de Exemple ni de la plateforme.
    const t = await texte(createElement(InvoicePdf, { data: { ...base, entreprise: entreprisePdfDepuis(IDENTITE_FICTIVE, "facture") } }));
    expect(t).toContain("Toitures Test");
    expect(t).toContain("1111-2222 Québec inc.");
    expect(t).toContain("Lévis, QC G6V 1A1");
    expect(t).toContain("Merci de votre confiance — Toitures Test");
    expect(t).not.toContain("Battlefield");
    expect(t).not.toMatch(/\bOperatrice\b/);

    // Exemple : son nom, ses coordonnées, ses numéros de taxes et son pied ; ni téléphone ni RBQ sur la FACTURE.
    const orgOp = identiteDepuis({ ...PARAMETRES_OPERATRICE, numeroTps: "123456789 RT0001", numeroTvq: "1234567890 TQ0001", piedFacture: "Virement Interac à info@exemple-construction.ca.", interacQuestion: "travaux", interacReponse: "reponse-exemple" }, BRANDKIT_OPERATEUR, true);
    const f = await texte(createElement(InvoicePdf, { data: { ...base, entreprise: entreprisePdfDepuis(orgOp, "facture") } }));
    expect(f).toContain("Exemple Construction");
    expect(f).toContain("1234-5678 Québec inc.");
    expect(f).toContain("100, rue Principale");
    expect(f).toContain("Québec, QC G1A 1A1");
    expect(f).toContain("info@exemple-construction.ca");
    expect(f).toContain("TPS : 123456789 RT0001");
    expect(f).toContain("TVQ : 1234567890 TQ0001");
    expect(f).toContain("Virement Interac à info@exemple-construction.ca.");
    expect(f).not.toContain("Merci de votre confiance — Exemple Construction"); // remplacé par le pied des paramètres
    expect(f).not.toContain("Battlefield");
    expect(f).not.toContain("Gestion de chantiers");
    expect(f).not.toMatch(/418.?929.?5699|418.?209.?3233|1234-5678-9-01/);
    expect(f).not.toContain("Paiement par dépôt direct"); // aucun spécimen déposé

    // Encadré « Comment payer » : absent d'une facture à 0 $ ; présent dès qu'il y a un montant à payer.
    expect(f).not.toContain("Comment payer");
    const du = await texte(createElement(InvoicePdf, { data: { ...base, numero: "FAC-000023", total: 157.53, entreprise: entreprisePdfDepuis(orgOp, "facture") } }));
    expect(du).toContain("Comment payer");
    expect(du).toContain("Virement Interac");
    expect(du).toMatch(/Envoyer à :\s*info@exemple-construction\.ca/);
    expect(du).toMatch(/Montant :\s*157,53/);
    expect(du).toMatch(/Message \/ référence :\s*FAC-000023/);
    expect(du).toMatch(/Question de sécurité :\s*travaux/);
    expect(du).toMatch(/Réponse :\s*reponse-exemple/);
    expect(du).not.toContain("Dépôt direct"); // aucun spécimen déposé
    // Paiement partiel : le montant à payer est le SOLDE ; facture entièrement payée : plus d'encadré.
    const partiel = await texte(createElement(InvoicePdf, { data: { ...base, total: 157.53, paye: 100, solde: 57.53, entreprise: entreprisePdfDepuis(orgOp, "facture") } }));
    expect(partiel).toMatch(/Montant :\s*57,53/);
    const paye = await texte(createElement(InvoicePdf, { data: { ...base, total: 157.53, paye: 157.53, solde: 0, entreprise: entreprisePdfDepuis(orgOp, "facture") } }));
    expect(paye).not.toContain("Comment payer");
    // Sans question ni réponse (dépôt automatique) : ces deux lignes ne sont pas imprimées.
    const auto = await texte(createElement(InvoicePdf, { data: { ...base, total: 10, entreprise: entreprisePdfDepuis(IDENTITE_OPERATRICE, "facture") } }));
    expect(auto).toContain("Envoyer à :");
    expect(auto).not.toMatch(/Question de sécurité|Réponse :/);

    // Numéros de taxes vides : aucune ligne « TPS : » ; sans pied : le remerciement au nom de l'entreprise.
    const sans = await texte(createElement(InvoicePdf, { data: { ...base, entreprise: entreprisePdfDepuis(IDENTITE_OPERATRICE, "facture") } }));
    expect(sans).not.toMatch(/TPS :|TVQ :/);
    expect(sans).toContain("Merci de votre confiance — Exemple Construction");

    // Spécimen de chèque : titre « Paiement par dépôt direct », facture toujours sur UNE page.
    const PNG = await (await import("sharp")).default({ create: { width: 900, height: 400, channels: 3, background: "#eeeeee" } }).png().toBuffer();
    const lignes = Array.from({ length: 4 }, (_, i) => ({ description: `Ligne ${i + 1}`, quantite: 1, prixUnitaire: 100, montant: 100 }));
    const b = Buffer.from(await renderToBuffer(createElement(InvoicePdf, { data: { ...base, numero: "FAC-000023", lignes, sousTotal: 400, total: 459.9, notes: "Merci.", entreprise: entreprisePdfDepuis(orgOp, "facture", { specimen: PNG }) } }) as never));
    expect(await textePdf(b)).toContain("Paiement par dépôt direct");
    expect((await textePdf(b)).replace(/\s+/g, " ")).toContain("Voir le spécimen de chèque ci-dessous — indiquez FAC-000023 comme référence.");
    expect((b.toString("latin1").match(/\/Type\s*\/Page\b/g) ?? []).length).toBe(1);

    // Devis simple : mêmes coordonnées PLUS le téléphone des soumissions et la licence RBQ ; pied par défaut.
    const d = await texte(createElement(QuotePdf, { data: { ...base, numero: "SOU-1", entreprise: entreprisePdfDepuis(orgOp, "soumission") } }));
    expect(d).toContain("Exemple Construction");
    expect(d).toContain("418 555-0142");
    expect(d).toContain("RBQ 1234-5678-9-01");
    expect(d).toContain("Merci de votre confiance — Exemple Construction");
    expect(d).not.toContain("Battlefield");
  }, 60_000);
});
