import { describe, expect, it } from "vitest";
import { IDENTITE_FICTIVE, IDENTITE_OPERATRICE, CHAINES_OPERATRICE } from "@/lib/organisation/identites.test.data";
import { ETAPES_PARTENAIRE, courrielPartenaire, estReponseACourrielPartenaire, expediteurDepuis, nomExpediteur, textoPartenaire } from "./gabarits";
import { ENTENTES } from "./ententes-texte";
import { MODELES_ENTENTE } from "./ententes-modeles";
import { remplirJetons, valeursJetons } from "./ententes-jetons";
import { courrielPartenaire as courrielEntente, remplirEntente } from "./entente";
import { declarationClient } from "./reference";
import { promptSysteme } from "./agent";
import { ETAPES_PRIX, courrielPrix, courrielReponseSt, estReponseACourrielPrix, gainsSousTraitant } from "@/lib/sous-traitants/gabarits-prix";
import { promptSt } from "@/lib/sous-traitants/agent-prix";
import { courrielDemandePrix } from "@/lib/fournisseurs/demande-prix";

/** Étape 0 T0.3 : les courriels, ententes et consignes IA des partenaires / sous-traitants / fournisseurs viennent de l'identité. */
const OPERATRICE = expediteurDepuis(IDENTITE_OPERATRICE, { adressePostale: "1 rue Exemple, Québec QC G1A 1A1" });
const TEST = expediteurDepuis(IDENTITE_FICTIVE, { adressePostale: "1, rue des Essais, Lévis" });
const MAINTENANT = new Date("2026-11-10T15:00:00Z");

function sansOperatrice(texte: string) {
  for (const c of CHAINES_OPERATRICE) expect(texte, `« ${c} » ne doit pas apparaître`).not.toContain(c);
}

describe("identité Exemple : rendu inchangé", () => {
  it("expéditeur : mêmes libellés qu'avant (pied LCAP, signature, nom affiché)", () => {
    expect(OPERATRICE.raisonSociale).toBe("Exemple Construction — 1234-5678 Québec inc.");
    expect(OPERATRICE.rbq).toBe("RBQ 1234-5678-9-01");
    expect(OPERATRICE.telephone).toBe("418-555-0100");
    expect(nomExpediteur(OPERATRICE)).toBe("Alex Admin | Exemple Construction");
  });
  it("jetons des ententes = valeurs d'origine (texte juridique identique caractère pour caractère)", () => {
    expect(valeursJetons(IDENTITE_OPERATRICE)).toEqual({
      raisonSociale: "1234-5678 Québec Inc.",
      licenceRbq: "1234-5678-9-01",
      adresse: "100, rue Principale, Québec (Québec) G1A 1A1",
      representant: "Alex Admin",
      marque: "Exemple",
      MARQUE: "EXEMPLE",
    });
    for (const t of Object.values(ENTENTES)) expect(remplirJetons(t, IDENTITE_OPERATRICE)).not.toMatch(/\{\{\w+\}\}/);
    for (const m of Object.values(MODELES_ENTENTE)) expect(remplirJetons(m.html, IDENTITE_OPERATRICE, { html: true })).not.toMatch(/\{\{\w+\}\}/);
  });
  it("courriel partenaire j0 : signature et site", () => {
    const { html } = courrielPartenaire({ etape: "j0", nom: "Julie Tremblay", type: "Designer", agence: null, lienInteret: "https://x/i", lienDesabonnement: "https://x/d", identite: OPERATRICE });
    expect(html).toContain("<strong>Alex Admin</strong>");
    expect(html).toContain(">exemple-construction.ca</a>");
    expect(html).toContain('src="https://exemple-construction.ca/assets/img/logo.png"');
    expect(html).toContain("entreprise licenciée RBQ (1234-5678-9-01)");
  });
  it("courriel d'entente : téléphone au format d'origine", () => {
    expect(courrielEntente("Julie", ["Bonjour"], "https://x/l", "Lire", OPERATRICE)).toContain("Exemple Construction · 418 555-0100 · <a href=\"https://exemple-construction.ca\"");
  });
  it("déclaration du client et consigne IA", () => {
    expect(declarationClient("Julie", IDENTITE_OPERATRICE)).toContain("à Exemple — Rénovation et Terrassement (1234-5678 Québec inc.)");
    expect(promptSysteme({ nom: "Julie", agence: null, type: "Courtier immobilier", canal: "SMS", occupes: [], maintenant: MAINTENANT, identite: OPERATRICE })).toMatch(
      /^Tu écris au nom de Alex Admin, fondateur de Exemple Construction \(1234-5678 Québec inc\., licence RBQ 1234-5678-9-01\), .* \(exemple-construction\.ca\)\./,
    );
  });
});

describe("identité fictive « Toitures Test » : aucune valeur de Exemple", () => {
  it("courriels et textos partenaires (toutes les étapes)", () => {
    for (const etape of ETAPES_PARTENAIRE) {
      const c = courrielPartenaire({ etape, nom: "Julie Tremblay", type: "Courtier immobilier", agence: "RE/MAX", lienInteret: "https://x/i", lienDesabonnement: "https://x/d", identite: TEST });
      sansOperatrice(c.sujet + c.html);
      expect(c.html).toContain("Toitures Test");
      expect(c.html).toContain("Paule Essai");
      expect(estReponseACourrielPartenaire(`Re: ${c.sujet}`, IDENTITE_FICTIVE)).toBe(true);
      sansOperatrice(textoPartenaire({ etape, nom: "Julie Tremblay", agence: null, identite: TEST }) ?? "");
    }
    expect(textoPartenaire({ etape: "j0", nom: "Julie Tremblay", agence: null, identite: TEST })).toContain("ici Paule Essai de Toitures Test");
  });
  it("ententes (tous les modèles) et texte donné à l'IA", () => {
    for (const cle of Object.keys(MODELES_ENTENTE)) {
      const html = remplirEntente(cle, { nom: "Julie Tremblay", entreprise: "RE/MAX", permis: "D1", adresse: "1 rue X", telephone: "418 555-0000", courriel: "j@x.ca" }, { titreType: "Courtier", envoyeeAt: MAINTENANT, identite: IDENTITE_FICTIVE });
      sansOperatrice(html);
      expect(html).toContain("1111-2222 Québec Inc.");
      expect(html).toContain("Signée électroniquement par Paule Essai");
    }
    for (const t of Object.values(ENTENTES)) sansOperatrice(remplirJetons(t, IDENTITE_FICTIVE));
    sansOperatrice(declarationClient("Julie", IDENTITE_FICTIVE));
    sansOperatrice(courrielEntente("Julie", ["Bonjour"], "https://x/l", "Lire", TEST));
  });
  it("consignes IA (partenaires, sous-traitants)", () => {
    const p = promptSysteme({ nom: "Julie", agence: null, type: "Courtier immobilier", canal: "EMAIL", occupes: [], maintenant: MAINTENANT, identite: TEST });
    sansOperatrice(p);
    expect(p).toContain("Tu écris au nom de Paule Essai, fondateur de Toitures Test (1111-2222 Québec inc., licence RBQ 1111-2222-33)");
    const s = promptSt({ nom: "Plomberie X", contactNom: null, specialite: "Plombier", lien: "https://x/t", mode: "reponse", maintenant: MAINTENANT, identite: TEST });
    sansOperatrice(s);
    expect(s).toContain("(toitures-test.ca)");
  });
  it("demandes de prix (sous-traitants, fournisseurs)", () => {
    const base = { specialite: "Fournisseur d'armoires", contactNom: "Julie Tremblay", entreprise: "Armoires X", lienTarifs: "https://x/t", lienDesabonnement: "https://x/d", identite: TEST };
    for (const etape of ETAPES_PRIX) {
      const c = courrielPrix({ ...base, etape });
      sansOperatrice(c.sujet + c.html);
      expect(estReponseACourrielPrix(`Re: ${c.sujet}`, IDENTITE_FICTIVE)).toBe(true);
    }
    sansOperatrice(gainsSousTraitant("Plombier", IDENTITE_FICTIVE.signature).join(" "));
    sansOperatrice(courrielReponseSt({ contactNom: "Julie Tremblay", texte: "Merci", demandePrix: true, lienTarifs: "https://x/t", identite: TEST, lienDesabonnement: "https://x/d" }));
    const f = courrielDemandePrix({ fournisseur: "Carrière X", contactNom: null, articles: [{ materialId: "m", code: "C", nom: "Pierre", unite: "tonne", quantite: 2 }], adresseLivraison: null, dateSouhaitee: null, message: null, lien: "https://x/l", identite: TEST, lienDesabonnement: "https://x/d" });
    sansOperatrice(f.sujet + f.html + f.texte);
    expect(f.texte).toContain("Paule Essai, Toitures Test");
  });
});
