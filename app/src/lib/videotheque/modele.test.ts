/** Vidéothèque : choix de la vidéo (moment × type), repli, reprise du plan 21, règles d'envoi, textes sans montant. */
import { describe, expect, it } from "vitest";
import {
  apresTravauxPret,
  avantTravauxDu,
  choisirCase,
  cleAutoProjet,
  lireVideotheque,
  remplacerCase,
  typeDepuis,
  urlValide,
  type Videotheque,
} from "./modele";
import { textesVideo } from "./textes";
import { contientMontant } from "@/lib/courriel/transactionnels";

const vide: Videotheque = { cases: {}, joursAvantDebut: 3, joursApresFin: 1 };
const avec = (vt: Videotheque, m: Parameters<typeof remplacerCase>[1], t: Parameters<typeof remplacerCase>[2], titre: string, actif = true) =>
  remplacerCase(vt, m, t, { documentId: `doc-${titre}`, url: null, posterId: null, titre, actif }, new Date("2026-11-30T15:00:00Z"));

describe("choix de la vidéo selon le moment et le type", () => {
  const vt = avec(avec(avec(vide, "AVANT_RENCONTRE", "INTERIEUR", "Rencontre int"), "AVANT_RENCONTRE", "EXTERIEUR", "Rencontre ext"), "APRES_TRAVAUX", "EXTERIEUR", "Après ext");
  it("la case du moment et du type", () => {
    expect(choisirCase(vt, "AVANT_RENCONTRE", "INTERIEUR")?.case.titre).toBe("Rencontre int");
    expect(choisirCase(vt, "AVANT_RENCONTRE", "EXTERIEUR")?.case.titre).toBe("Rencontre ext");
    expect(choisirCase(vt, "APRES_TRAVAUX", "EXTERIEUR")?.case.titre).toBe("Après ext");
  });
  it("type inconnu → intérieur", () => {
    expect(choisirCase(vt, "AVANT_RENCONTRE", null)).toMatchObject({ type: "INTERIEUR", case: { titre: "Rencontre int" } });
  });
  it("case vide → rien (aucun repli sur l'autre type)", () => {
    expect(choisirCase(vt, "APRES_TRAVAUX", "INTERIEUR")).toBeNull();
    expect(choisirCase(vt, "APRES_TRAVAUX", null)).toBeNull();
    expect(choisirCase(vt, "AVANT_TRAVAUX", "EXTERIEUR")).toBeNull();
  });
  it("case inactive → rien", () => {
    const off = avec(vt, "AVANT_RENCONTRE", "INTERIEUR", "Rencontre int", false);
    expect(choisirCase(off, "AVANT_RENCONTRE", "INTERIEUR")).toBeNull();
  });
  it("case sans vidéo ni lien : jamais active", () => {
    const v = remplacerCase(vide, "AVANT_TRAVAUX", "INTERIEUR", { documentId: null, url: null, posterId: null, titre: "x", actif: true });
    expect(v.cases["AVANT_TRAVAUX:INTERIEUR"]?.actif).toBe(false);
    expect(choisirCase(v, "AVANT_TRAVAUX", "INTERIEUR")).toBeNull();
  });
  it("lien externe accepté (https), jamais javascript:", () => {
    const v = remplacerCase(vide, "AVANT_TRAVAUX", "INTERIEUR", { documentId: null, url: "https://youtu.be/abc", posterId: null, titre: "", actif: true });
    expect(choisirCase(v, "AVANT_TRAVAUX", "INTERIEUR")?.case).toMatchObject({ url: "https://youtu.be/abc", titre: "Préparer le début de vos travaux" });
    expect(urlValide("javascript:alert(1)")).toBeNull();
  });
});

describe("reprise de la vidéo du plan 21 (aucune régression)", () => {
  it("sans vidéothèque : l'ancienne vidéo devient « avant la rencontre » des deux types", () => {
    const vt = lireVideotheque(null, { videoId: "cmw-video", posterId: "cmw-img" });
    for (const t of ["INTERIEUR", "EXTERIEUR"] as const) expect(choisirCase(vt, "AVANT_RENCONTRE", t)?.case).toMatchObject({ documentId: "cmw-video", posterId: "cmw-img", actif: true });
    expect(choisirCase(vt, "AVANT_RENCONTRE", null)?.case.documentId).toBe("cmw-video");
    expect(choisirCase(vt, "AVANT_TRAVAUX", "INTERIEUR")).toBeNull();
  });
  it("sans ancienne vidéo : rien", () => {
    expect(choisirCase(lireVideotheque(null), "AVANT_RENCONTRE", "INTERIEUR")).toBeNull();
  });
  it("la vidéothèque enregistrée l'emporte et se relit telle quelle", () => {
    const vt = avec(vide, "AVANT_TRAVAUX", "EXTERIEUR", "Prépa ext");
    const relu = lireVideotheque(JSON.stringify(vt), { videoId: "ancienne", posterId: null });
    expect(relu.cases["AVANT_RENCONTRE:INTERIEUR"]).toBeUndefined();
    expect(choisirCase(relu, "AVANT_TRAVAUX", "EXTERIEUR")?.case.titre).toBe("Prépa ext");
    expect(lireVideotheque("{pas du json", { videoId: "v", posterId: null }).cases["AVANT_RENCONTRE:INTERIEUR"]?.documentId).toBe("v");
  });
  it("actifDepuis : posé à l'activation, gardé ensuite, retiré à la désactivation", () => {
    const a = avec(vide, "APRES_TRAVAUX", "INTERIEUR", "Merci");
    const depuis = a.cases["APRES_TRAVAUX:INTERIEUR"]?.actifDepuis;
    expect(depuis).toBe("2026-11-30T15:00:00.000Z");
    const b = remplacerCase(a, "APRES_TRAVAUX", "INTERIEUR", { documentId: "doc-2", url: null, posterId: null, titre: "Merci 2", actif: true }, new Date("2026-12-05T15:00:00Z"));
    expect(b.cases["APRES_TRAVAUX:INTERIEUR"]?.actifDepuis).toBe(depuis);
    expect(avec(b, "APRES_TRAVAUX", "INTERIEUR", "Merci", false).cases["APRES_TRAVAUX:INTERIEUR"]?.actifDepuis).toBeNull();
  });
});

describe("intérieur ou terrassement", () => {
  it("type de la soumission d'abord", () => {
    expect(typeDepuis({ typeSoumission: "EXTERIEUR", categorieCode: "CUISINE" })).toBe("EXTERIEUR");
    expect(typeDepuis({ typeSoumission: "RENOVATION_INTERIEURE", categorieCode: "TERRASSEMENT" })).toBe("INTERIEUR");
  });
  it("puis le type de travaux du lead, puis le secteur", () => {
    expect(typeDepuis({ categorieCode: "TERRASSEMENT" })).toBe("EXTERIEUR");
    expect(typeDepuis({ categorieCode: "SALLE_DE_BAIN" })).toBe("INTERIEUR");
    expect(typeDepuis({ categorieCode: "PERSO", secteur: "PAVAGE" })).toBe("EXTERIEUR");
  });
  it("inconnu → null (soumission sans type ignorée)", () => {
    expect(typeDepuis({ typeSoumission: null, categorieCode: null, secteur: "CONSTRUCTION" })).toBeNull();
  });
});

describe("quand partent les vidéos de projet", () => {
  it("avant les travaux : du jour d'envoi jusqu'à la veille du début", () => {
    expect(avantTravauxDu("2026-12-01", "2026-12-02", "2026-12-07")).toBe(false);
    expect(avantTravauxDu("2026-12-02", "2026-12-02", "2026-12-07")).toBe(true);
    expect(avantTravauxDu("2026-12-04", "2026-12-02", "2026-12-07")).toBe(true);
    expect(avantTravauxDu("2026-12-07", "2026-12-02", "2026-12-07")).toBe(false);
  });
  const maintenant = new Date("2026-12-10T15:00:00Z");
  const actif = "2026-12-01T00:00:00.000Z";
  it("après les travaux : terminé (termineLe) après l'activation, jour d'envoi atteint", () => {
    const termine = { termineLe: new Date("2026-12-08T20:00:00Z") };
    expect(apresTravauxPret(termine, actif, "2026-12-09", "2026-12-09", maintenant)).toBe(true);
    expect(apresTravauxPret(termine, actif, "2026-12-08", "2026-12-09", maintenant)).toBe(false);
  });
  it("jamais sans termineLe (projets terminés avant la migration), avant l'activation, ni après 60 jours", () => {
    expect(apresTravauxPret({ termineLe: null }, actif, "2026-12-10", "2026-12-01", maintenant)).toBe(false);
    expect(apresTravauxPret({ termineLe: new Date("2026-11-20T20:00:00Z") }, actif, "2026-12-10", "2026-11-21", maintenant)).toBe(false);
    expect(apresTravauxPret({ termineLe: new Date("2026-12-08T20:00:00Z") }, null, "2026-12-10", "2026-12-09", maintenant)).toBe(false);
    expect(apresTravauxPret({ termineLe: new Date("2026-12-08T20:00:00Z") }, "2026-01-01T00:00:00Z", "2027-03-01", "2026-12-09", new Date("2027-03-01T15:00:00Z"))).toBe(false);
  });
  it("une seule clé par projet et par moment", () => {
    expect(cleAutoProjet("P1", "AVANT_TRAVAUX")).toBe("projet:P1:AVANT_TRAVAUX");
    expect(cleAutoProjet("P1", "AVANT_TRAVAUX")).not.toBe(cleAutoProjet("P1", "APRES_TRAVAUX"));
  });
});

describe("textes au client", () => {
  const identite = { nom: "Exemple Construction", signature: "Exemple" };
  it("texto et courriel : lien, signé Exemple, aucun montant", () => {
    for (const m of ["AVANT_RENCONTRE", "AVANT_TRAVAUX", "APRES_TRAVAUX"] as const) {
      const t = textesVideo(identite, m, { prenom: "Julie", titre: "Préparer vos travaux", lien: "https://x/rencontre/v/E1/abc", poster: "https://x/p.jpg" });
      expect(t.sms).toContain("https://x/rencontre/v/E1/abc");
      expect(t.sms).toMatch(/Exemple$/);
      expect(t.html).toContain('href="https://x/rencontre/v/E1/abc"');
      expect(t.html).toContain("Exemple</p>");
      expect(contientMontant(t.sms + t.html + t.sujet)).toBe(false);
    }
  });
  it("titre avec un montant : refusé plutôt qu'envoyé", () => {
    expect(() => textesVideo(identite, "APRES_TRAVAUX", { prenom: "Julie", titre: "Promo 500 $", lien: "https://x/v" })).toThrow(/montant/);
  });
  it("titre échappé dans le courriel", () => {
    const t = textesVideo(identite, "AVANT_TRAVAUX", { prenom: "Marc", titre: "<b>x</b>", lien: "https://x/v" });
    expect(t.html).not.toContain("<b>x</b>");
  });
});
