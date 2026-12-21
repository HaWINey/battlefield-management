import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { publicSignUrl, publicSignUrlApercuEquipe, publicSuiviUrl, signInvoiceToken, signProjectToken, signQuoteToken, verifyProjectToken, verifyQuoteToken } from "./public-link";

/** Jeton de la page de suivi du client (lot 7.1) : clé dérivée propre aux suivis, distincte des soumissions et factures. */
describe("jeton de suivi du projet", () => {
  const avant = process.env.AUTH_SECRET;
  beforeEach(() => { process.env.AUTH_SECRET = "secret-de-test-suivi"; });
  afterEach(() => { process.env.AUTH_SECRET = avant; });

  it("le jeton du projet ouvre CE projet seulement", () => {
    const sig = signProjectToken("projetA");
    expect(sig).toMatch(/^[0-9a-f]{24}$/);
    expect(verifyProjectToken("projetA", sig)).toBe(true);
    expect(verifyProjectToken("projetB", sig)).toBe(false);
    expect(verifyProjectToken("projetA", sig.slice(0, 23))).toBe(false);
    expect(verifyProjectToken("projetA", "")).toBe(false);
  });

  it("un jeton de SOUMISSION (ou de facture) du même id n'ouvre jamais un suivi, et inversement", () => {
    const id = "cm-meme-id";
    expect(signQuoteToken(id)).not.toBe(signProjectToken(id));
    expect(verifyProjectToken(id, signQuoteToken(id))).toBe(false);
    expect(verifyProjectToken(id, signInvoiceToken(id))).toBe(false);
    expect(verifyQuoteToken(id, signProjectToken(id))).toBe(false);
  });

  it("le jeton dépend du secret ; sans AUTH_SECRET, aucun jeton n'est valide", () => {
    const sig = signProjectToken("projetA");
    process.env.AUTH_SECRET = "autre-secret";
    expect(verifyProjectToken("projetA", sig)).toBe(false);
    delete process.env.AUTH_SECRET;
    expect(signProjectToken("projetA")).toBe("");
    expect(verifyProjectToken("projetA", "")).toBe(false);
    expect(verifyProjectToken("projetA", sig)).toBe(false);
  });

  it("adresse publique /suivi/<projet>/<jeton>", () => {
    process.env.AUTH_URL = "https://crm.exemple.test/";
    expect(publicSuiviUrl("projetA")).toBe(`https://crm.exemple.test/suivi/projetA/${signProjectToken("projetA")}`);
  });
});

/** L4-13 : lien « Ouvrir comme le client (non compté) » = même page + ?apercu=equipe (la page n'envoie pas l'ouverture). */
describe("lien d'aperçu de l'équipe", () => {
  it("même page de signature, marquée apercu=equipe", () => {
    expect(publicSignUrlApercuEquipe("devisA")).toBe(`${publicSignUrl("devisA")}?apercu=equipe`);
  });
});
