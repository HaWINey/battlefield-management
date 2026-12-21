import { describe, expect, it } from "vitest";
import { destinatairesEnvoi, texteDuCourriel } from "./soumission-envoi-apercu";

describe("destinatairesEnvoi (même règle que l'envoi réel)", () => {
  it("client d'abord", () => {
    expect(destinatairesEnvoi({ client: { name: "Guy Essai", email: "g@x.ca", phone: "4185550000" }, lead: { title: "Pavé", phone: "4185551111", contacts: [{ nom: "Autre", email: "a@x.ca" }] } }))
      .toEqual({ destNom: "Guy Essai", prenom: "Guy", email: "g@x.ca", phone: "4185551111" });
  });
  it("sinon le 1er contact du lead, puis le titre du lead", () => {
    expect(destinatairesEnvoi({ lead: { title: "Pavé", phone: null, contacts: [{ nom: "Julie Roy", email: "j@x.ca", telephone: "4185552222" }] } }))
      .toEqual({ destNom: "Julie Roy", prenom: "Julie", email: "j@x.ca", phone: "4185552222" });
    expect(destinatairesEnvoi({ lead: { title: "Terrassement", contacts: [] } })).toMatchObject({ destNom: "Terrassement", email: null, phone: null });
    expect(destinatairesEnvoi({})).toMatchObject({ destNom: "client" });
  });
});

describe("texteDuCourriel", () => {
  it("paragraphes et entités en texte lisible, lien gardé", () => {
    const t = texteDuCourriel(`<p>Bonjour Guy,</p><p><a href="https://x.ca/s/1">Consulter &amp; signer</a></p><p>Merci,<br/>Exemple</p>`);
    expect(t).toBe("Bonjour Guy,\n\nConsulter & signer\n\nMerci,\nExemple");
  });
});
