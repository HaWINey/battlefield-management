import { describe, it, expect } from "vitest";
import { courrielPrix, courrielReponseSt, estReponseACourrielPrix, ETAPES_PRIX, gainsSousTraitant } from "./gabarits-prix";
import { estReponseACourrielPartenaire } from "@/lib/partenaires/gabarits";
import { ARTICLES_PAR_SPECIALITE, articlesPour, articleParCle, demandePrixPossible } from "./articles-prix";
import { SPECIALITES } from "./specialites";
import { lireSortieSt, lignesUtiles } from "./agent-prix";

import { expediteurDepuis } from "@/lib/partenaires/gabarits";
import { IDENTITE_OPERATRICE } from "@/lib/organisation/identites.test.data";

const identite = expediteurDepuis(IDENTITE_OPERATRICE, { adressePostale: "1 rue Test, Québec" });
const base = { specialite: "Plombier", contactNom: "Julie Tremblay", entreprise: "Plomberie Tremblay inc.", lienTarifs: "https://x/sous-traitant/a/b", lienDesabonnement: "https://x/sous-traitant/a/b/desabonner", identite };

describe("courriels de demande de prix", () => {
  it("j0 : offre d'abord (sous-traitance récurrente, réseautage, référencement), signé l'admin, lien et désabonnement", () => {
    const { sujet, html } = courrielPrix({ ...base, etape: "j0" });
    expect(sujet).toBe("Du travail régulier en sous-traitance à Québec");
    expect(html).toContain("Bonjour Julie,");
    expect(html).toContain("travail récurrent en sous-traitance");
    expect(html).toContain("soirée de réseautage");
    expect(html).toContain("programme de référencement");
    expect(html).toContain("Alex Admin");
    expect(html).toContain("Est-ce que c'est quelque chose qui vous intéresse?");
    // 1er contact = l'intérêt : aucune demande de prix ni lien vers le formulaire (L'admin, 2026-11-07).
    expect(html).not.toContain(`href="${base.lienTarifs}"`);
    expect(html).not.toMatch(/il me faudrait vos prix|vos tarifs comme/i);
    expect(html).toContain("se désabonner");
    expect(html).toContain("1 rue Test, Québec");
    expect(html).toContain("à Plomberie Tremblay");
  });
  it("jamais de montant en dollars dans les courriels", () => {
    for (const etape of ETAPES_PRIX) for (const sp of SPECIALITES) {
      const { html } = courrielPrix({ ...base, specialite: sp, etape });
      expect(html).not.toMatch(/\d\s?\$/);
    }
  });
  it("fournisseur : on parle de commandes", () => {
    expect(courrielPrix({ ...base, specialite: "Fournisseur d'armoires", etape: "j0" }).sujet).toMatch(/commandes/);
    expect(gainsSousTraitant("Fournisseur d'armoires", "Exemple")[0]).toMatch(/commandes/);
  });
  it("les réponses sont reconnues, et ne se mêlent pas à celles des partenaires", () => {
    for (const etape of ETAPES_PRIX) {
      const s = courrielPrix({ ...base, etape }).sujet;
      expect(estReponseACourrielPrix(`Re: ${s}`, IDENTITE_OPERATRICE)).toBe(true);
      expect(estReponseACourrielPartenaire(`Re: ${s}`, IDENTITE_OPERATRICE)).toBe(false);
    }
    expect(estReponseACourrielPrix("Du travail régulier en sous-traitance à Québec", IDENTITE_OPERATRICE)).toBe(false);
  });
});

describe("articles demandés", () => {
  it("clés uniques par spécialité, au format de la grille", () => {
    for (const [sp, liste] of Object.entries(ARTICLES_PAR_SPECIALITE)) {
      const cles = liste!.map((a) => a.cle);
      expect(new Set(cles).size, sp).toBe(cles.length);
      for (const c of cles) expect(c).toMatch(/^[a-z0-9-]+$/);
    }
  });
  it("repli taux horaire + minimum ; les designers ne reçoivent pas de demande", () => {
    expect(articlesPour("Autre").map((a) => a.cle)).toEqual(["st-taux-horaire", "st-minimum-deplacement"]);
    expect(articleParCle("plomberie-sdb")?.unite).toBe("forfait");
    expect(demandePrixPossible("Designer intérieur")).toBe(false);
    expect(demandePrixPossible("Plombier")).toBe(true);
  });
});

describe("sortie de l'IA", () => {
  it("lit les montants québécois et garde seulement les lignes chiffrées", () => {
    const s = lireSortieSt(JSON.stringify({
      reponse: "Merci!", action: "PRIX_RECUS",
      prix: [
        { cle: "ceramique-plancher", libelle: "Pose plancher", unite: "pi²", prix: "6,50 $", source: "courriel" },
        { cle: null, libelle: "Douche", unite: "pi²", prix: null, prixMin: 8, prixMax: "12", source: "liste.pdf" },
        { cle: null, libelle: "Sans prix", unite: "un", prix: null },
      ],
      gamme: "HAUT_DE_GAMME", referencement: true, resume: "ok",
    }));
    expect(s?.prix[0].prix).toBe(6.5);
    expect(lignesUtiles(s!.prix).map((l) => l.libelle)).toEqual(["Pose plancher", "Douche"]);
    expect(s?.gamme).toBe("HAUT_DE_GAMME");
    expect(s?.referencement).toBe(true);
  });
  it("rendez-vous d'appel : CONFIRMER_RDV avec son moment, « urgent » lu", () => {
    const s = lireSortieSt(JSON.stringify({ reponse: "Parfait, l'admin vous appelle jeudi à 10 h.", action: "CONFIRMER_RDV", creneau: "2026-11-12T10:00:00-05:00", urgent: false }));
    expect(s?.action).toBe("CONFIRMER_RDV");
    expect(s?.creneau).toBe("2026-11-12T10:00:00-05:00");
    expect(lireSortieSt(JSON.stringify({ reponse: "x", action: "PROPOSER_RDV", urgent: true }))?.urgent).toBe(true);
  });
  it("refuse une action inconnue ou du texte libre", () => {
    expect(lireSortieSt('{"reponse":"x","action":"ENVOYER_PRIX"}')).toBeNull();
    expect(lireSortieSt("pas du json")).toBeNull();
  });
});

describe("réponse de l'IA (courriel ordinaire)", () => {
  const o = { contactNom: "Julie Tremblay", texte: "Merci!\n\nPouvez-vous m'envoyer vos tarifs?", lienTarifs: "https://x/sous-traitant/a/b", identite, lienDesabonnement: "https://x/d" };
  it("pas de gabarit (L'admin, 2026-11-12) : ni logo, ni couleurs, ni tableau ; salutation et signature", () => {
    const html = courrielReponseSt({ ...o, demandePrix: false });
    expect(html).not.toMatch(/logo\.png|#d04c6c|<table|<img/);
    expect(html).toContain("Bonjour Julie,");
    expect(html).toContain("Alex Admin");
    expect(html).not.toContain("Inscrire mes tarifs en ligne");
  });
  it("demande de prix : lien du formulaire + mention de la grille PDF", () => {
    const html = courrielReponseSt({ ...o, demandePrix: true });
    expect(html).toContain("Inscrire mes tarifs en ligne");
    expect(html).toContain(`href="${o.lienTarifs}"`);
    expect(html).toContain("grille de tarifs en pièce jointe");
  });
});

describe("seul le 1er courriel est brandé", () => {
  it("j0 = gabarit OPERATRICE ; relances = courriel ordinaire avec ligne de désabonnement", () => {
    expect(courrielPrix({ ...base, etape: "j0" }).html).toContain("logo.png");
    for (const etape of ETAPES_PRIX.filter((e) => e !== "j0")) {
      const { html } = courrielPrix({ ...base, etape });
      expect(html).not.toMatch(/logo\.png|#d04c6c|<table|<img/);
      expect(html).toContain("Bonjour Julie,");
      expect(html).toContain("Alex Admin");
      expect(html).toContain(`href="${base.lienDesabonnement}"`);
      expect(html).toContain("1 rue Test, Québec");
    }
  });
});

describe("réponse depuis une autre adresse de l'entreprise", () => {
  it("domaine d'entreprise reconnu, jamais les messageries grand public", async () => {
    const { domaineEntreprise } = await import("./reponses-prix");
    expect(domaineEntreprise("Samuel@Electrique-Test.ca")).toBe("electrique-test.ca");
    expect(domaineEntreprise("jean@gmail.com")).toBeNull();
    expect(domaineEntreprise("x@videotron.ca")).toBeNull();
    expect(domaineEntreprise("pas-une-adresse")).toBeNull();
  });
});
