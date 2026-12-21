import { describe, expect, it } from "vitest";
import {
  ETAPES_PARTENAIRE,
  courrielPartenaire,
  famillePartenaire,
  nomAgence,
  salutation,
  expediteurDepuis,
  type EntreeCourriel,
} from "./gabarits";
import { IDENTITE_OPERATRICE } from "@/lib/organisation/identites.test.data";

const identite = expediteurDepuis(IDENTITE_OPERATRICE, { adressePostale: "1 rue Exemple, Québec QC G1A 1A1" });

function entree(over: Partial<EntreeCourriel> = {}): EntreeCourriel {
  return {
    etape: "j0",
    nom: "Julie Tremblay",
    type: "Designer intérieur",
    agence: "Studio Lumière",
    lienInteret: "https://exemple.test/partenaire/abc/sig",
    lienDesabonnement: "https://exemple.test/partenaire/abc/sig/desabonner",
    identite,
    ...over,
  };
}

describe("famillePartenaire", () => {
  it("reconnaît designers et courtiers", () => {
    expect(famillePartenaire("Designer intérieur")).toBe("designer");
    expect(famillePartenaire("Décoratrice")).toBe("designer");
    expect(famillePartenaire("Courtier immobilier")).toBe("courtier");
    expect(famillePartenaire("Agent immobilier")).toBe("courtier");
    expect(famillePartenaire("Architecte")).toBe("autre");
    expect(famillePartenaire(null)).toBe("autre");
  });

  it("reconnaît hypothécaire, assurance et démolition avant « courtier »", () => {
    expect(famillePartenaire("Courtier hypothécaire")).toBe("hypothecaire");
    expect(famillePartenaire("Courtier en assurance")).toBe("assurance");
    expect(famillePartenaire("Agent d'assurance")).toBe("assurance");
    expect(famillePartenaire("Expert en sinistre")).toBe("assurance");
    expect(famillePartenaire("Entreprise de démolition")).toBe("demolition");
    expect(famillePartenaire("Désamiantage / décontamination")).toBe("demolition");
    expect(famillePartenaire("Gestionnaire immobilier")).toBe("courtier");
    expect(famillePartenaire("Inspecteur en bâtiment")).toBe("autre");
  });
});

describe("nomAgence", () => {
  it("rend le nom d'entreprise présentable dans une phrase", () => {
    expect(nomAgence("RE/MAX ACCÈS inc.")).toBe("RE/MAX Accès");
    expect(nomAgence("BC ASSUR - Courtier d'assurance à Québec")).toBe("BC Assur");
    expect(nomAgence("Agence Ellipse Lévis | Agence autorisée Intact")).toBe("Agence Ellipse Lévis");
    expect(nomAgence("Assurances Fictif Marc & Associés Inc (Les)")).toBe("Assurances Fictif Marc & Associés");
    expect(nomAgence("DÉCONTAMINATION SOLID-AIR INC. - DÉCONTAMINATION MOISISSURES")).toBe("Décontamination Solid-Air");
    expect(nomAgence("Multi-Prêts")).toBe("Multi-Prêts");
    expect(nomAgence("Planiprêt")).toBe("Planiprêt");
  });
  it("aucune agence pour un domaine ou le propre nom de la personne", () => {
    expect(nomAgence("courtiers.exemple.ca")).toBeNull();
    expect(nomAgence("Steve Essai designer", "Steve Essai")).toBeNull();
    expect(nomAgence("Studio Design Essai", "Joëlle Dumont-Roy")).toBe("Studio Design Essai");
    expect(nomAgence(null)).toBeNull();
  });
});

describe("salutation", () => {
  it("utilise le prénom seulement pour un vrai nom", () => {
    expect(salutation("Julie Tremblay")).toBe("Bonjour Julie,");
    expect(salutation("Marie-Ève Côté")).toBe("Bonjour Marie-Ève,");
    expect(salutation("jtremblay")).toBe("Bonjour,");
    expect(salutation("info")).toBe("Bonjour,");
    expect(salutation("RE/MAX Québec")).toBe("Bonjour,");
    expect(salutation("")).toBe("Bonjour,");
  });
});

describe("courrielPartenaire", () => {
  const familles = [
    "Designer intérieur",
    "Courtier immobilier",
    "Architecte",
    "Courtier hypothécaire",
    "Courtier en assurance",
    "Entreprise de démolition",
  ];

  for (const type of familles) {
    for (const etape of ETAPES_PARTENAIRE) {
      it(`${type} / ${etape} : sans prix, signé Exemple, lien d'intérêt, pied LCAP complet`, () => {
        const { sujet, html } = courrielPartenaire(entree({ type, etape }));
        expect(sujet.length).toBeGreaterThan(5);
        // JAMAIS de prix (convention Exemple)
        // Texte VISIBLE seulement (la mise en page contient width="100%").
        expect(html.replace(/<[^>]+>/g, " ")).not.toMatch(/\$|prix|tarif|commission de \d|\d+ ?%/i);
        expect(html).not.toMatch(/\$/);
        // Vient de l'admin (demande de l'admin, 2026-11-03), plus de « Exemple » tout court.
        expect(html).toContain("Alex Admin");
        // Seul le 1er courriel porte le gabarit OPERATRICE ; les relances sont des courriels ordinaires (L'admin, 2026-11-12).
        if (etape === "j0") expect(html).toContain("logo.png");
        else expect(html).not.toMatch(/logo\.png|#d04c6c|<table/);
        expect(html).not.toContain("Exemple<br/>");
        // Plus de bouton « Ça m'intéresse » (L'admin, 2026-11-10) : on invite à répondre.
        expect(html).not.toContain('href="https://exemple.test/partenaire/abc/sig"');
        expect(html).not.toContain("Ça m'intéresse");
        expect(html).toContain("Répondez simplement à ce courriel");
        // LCAP : identité, adresse postale, téléphone, lien de désabonnement
        expect(html).toContain("1234-5678 Québec inc.");
        expect(html).toContain("1 rue Exemple, Québec QC G1A 1A1");
        expect(html).toContain("418-555-0100");
        expect(html).toContain('href="https://exemple.test/partenaire/abc/sig/desabonner"');
      });
    }
  }

  it("échappe le HTML venant des fiches importées", () => {
    const { html } = courrielPartenaire(entree({ nom: "<script>x</script> Bob", agence: '"><img src=x>' }));
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img src=x"); // seule image permise : le logo
    expect(html.match(/<img /g)?.length).toBe(1);
  });

  it("nomme l'agence dans les 4 courriels quand elle est connue", () => {
    for (const etape of ETAPES_PARTENAIRE) {
      expect(courrielPartenaire(entree({ etape, agence: "Studio Lumière" })).html).toContain("Studio Lumière");
      expect(courrielPartenaire(entree({ etape, agence: null })).html).not.toContain(" chez ");
    }
    expect(courrielPartenaire(entree({ etape: "j3", agence: "Studio Lumière" })).sujet).toContain("Studio Lumière");
  });
});

describe("destinataire (personne ou entreprise)", () => {
  it("une fiche Google Places est une entreprise : pas de prénom, le nom devient l'agence", async () => {
    const { destinataire, courrielPartenaire: c } = await import("./gabarits");
    const d = destinataire({ nom: "Studio Lumière Design", agence: null, googlePlaceId: "abc" });
    expect(d).toEqual({ nom: "", agence: "Studio Lumière Design" });
    const { html } = c(entree({ ...d }));
    expect(html).toMatch(/<p [^>]*>Bonjour,<\/p>/);
    expect(html).toContain("chez Studio Lumière Design");
    expect(destinataire({ nom: "Julie Tremblay", agence: "X", googlePlaceId: null })).toEqual({ nom: "Julie Tremblay", agence: "X" });
  });
});

describe("texto partenaire", () => {
  it("J0 et J7 seulement, signé l'admin, sans prix, avec STOP", async () => {
    const { textoPartenaire } = await import("./gabarits");
    const t0 = textoPartenaire({ etape: "j0", nom: "Julie Tremblay", agence: "RE/MAX ACCÈS inc.", identite })!;
    expect(t0).toMatch(/^Bonjour Julie, ici Alex Admin de Exemple Construction/);
    expect(t0).toContain("chez RE/MAX Accès");
    expect(t0).toContain("STOP");
    expect(t0).not.toMatch(/\$|prix|tarif|\d+ ?%/i);
    expect(textoPartenaire({ etape: "j7", nom: "", agence: null, identite })).toMatch(/^Bonjour, Alex/);
    expect(textoPartenaire({ etape: "j3", nom: "Julie Tremblay", agence: null, identite })).toBeNull();
    expect(textoPartenaire({ etape: "j14", nom: "Julie Tremblay", agence: null, identite })).toBeNull();
  });

  it("le courriel invite à répondre par courriel ou par texto", () => {
    const { html } = courrielPartenaire(entree({ identite: { ...identite, texto: "+15815550199" } }));
    expect(html).toContain("par texto au 581 555-0199");
  });
});

describe("réponses par courriel", () => {
  it("retire la citation de notre message", async () => {
    const { sansCitation } = await import("./gabarits");
    expect(sansCitation("Oui ça m'intéresse, appelle-moi demain.\n\nLe mar. 3 nov. 2026, à 15 h 38, Alex Admin <info@exemple-construction.ca> a écrit :\n> Bonjour Julie,")).toBe(
      "Oui ça m'intéresse, appelle-moi demain.",
    );
    expect(sansCitation("Non merci\r\n> citation")).toBe("Non merci");
    expect(sansCitation("Sure\n\nOn Tue, Nov 3, 2026 at 3:38 PM Exemple wrote:\nblah")).toBe("Sure");
    // Gmail coupe la ligne « On … wrote: » en deux (vrai cas, 2026-11-04).
    expect(sansCitation("salut peux tu m'en dire plus ?\n\nOn Wed, Nov 4, 2026 at 4:09\u202fPM Alex Admin | Exemple Construction <\ninfo@exemple-construction.ca> wrote:\n\n> Bonjour")).toBe("salut peux tu m'en dire plus ?");
  });

  it("reconnaît une réponse à un de nos courriels, même d'une autre adresse", async () => {
    const { estReponseACourrielPartenaire } = await import("./gabarits");
    expect(estReponseACourrielPartenaire("RE: Petit suivi — RE/MAX Accès et Exemple Construction", IDENTITE_OPERATRICE)).toBe(true);
    expect(estReponseACourrielPartenaire("Re: Référez-nous vos projets de cuisine et de salle de bain", IDENTITE_OPERATRICE)).toBe(true);
    expect(estReponseACourrielPartenaire("Référez-nous vos projets de cuisine et de salle de bain", IDENTITE_OPERATRICE)).toBe(false);
    expect(estReponseACourrielPartenaire("Re: Soumission cuisine", IDENTITE_OPERATRICE)).toBe(false);
  });
});

describe("réécriture 2026-11-05 : le bénéfice du partenaire d'abord", () => {
  it("le 1er paragraphe parle de son client, pas de « j'aimerais que vous nous référiez »", () => {
    for (const type of ["Designer intérieur", "Courtier immobilier", "Courtier hypothécaire", "Expert en sinistre", "Inspecteur en bâtiment"]) {
      const { html } = courrielPartenaire(entree({ type }));
      const texte = html.replace(/<[^>]+>/g, " ");
      expect(texte).not.toMatch(/j'aimerais que vous nous référiez/i);
      expect(texte).toContain("RBQ 1234-5678-9-01");
      expect(texte).toContain("2 jours ouvrables");
    }
  });
  it("commission : jamais promise aux experts en sinistre ni aux inspecteurs", async () => {
    const { textoPartenaire } = await import("./gabarits");
    for (const type of ["Expert en sinistre", "Inspecteur en bâtiment"]) {
      for (const etape of ETAPES_PARTENAIRE) expect(courrielPartenaire(entree({ etape, type })).html).not.toMatch(/commission/i);
      expect(textoPartenaire({ etape: "j0", nom: "Julie Tremblay", agence: null, type, identite })).not.toMatch(/commission/i);
    }
    expect(courrielPartenaire(entree({ type: "Designer intérieur" })).html).toMatch(/commission/i);
    expect(textoPartenaire({ etape: "j0", nom: "Julie Tremblay", agence: null, type: "Courtier immobilier", identite })).toMatch(/commission/i);
  });
  it("les nouveaux sujets sont reconnus comme réponses", async () => {
    const { estReponseACourrielPartenaire } = await import("./gabarits");
    expect(estReponseACourrielPartenaire("RE: Un entrepreneur fiable à recommander à vos clients", IDENTITE_OPERATRICE)).toBe(true);
    expect(estReponseACourrielPartenaire("Re: Pour vos clients chez RE/MAX Accès qui rénovent", IDENTITE_OPERATRICE)).toBe(true);
    expect(estReponseACourrielPartenaire("Re: Une soumission rapide pour vos dossiers d'achat-rénovation", IDENTITE_OPERATRICE)).toBe(true);
  });
});
