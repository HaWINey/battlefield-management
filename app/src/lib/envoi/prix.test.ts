import { describe, expect, it } from "vitest";
import { contientUnPrix, texteDuCourriel, texteVisibleHtml } from "./prix";

/** L1-01 — détecteur de prix unique de la garde d'envoi (union des deux anciens détecteurs). */
describe("contientUnPrix (garde d'envoi)", () => {
  it.each(["2 500 $", "$2500", "45$/pi²", "1,5 k$", "500 CAD", "500 dollars", "Dépôt : 1 149,75 $", "Dépôt : 1 149,75 $", "$ 500", "300 piastres", "Total 4,599.00$"])(
    "« %s » = prix",
    (t) => expect(contientUnPrix(t)).toBe(true),
  );
  it.each([
    "Depuis 2019, en 2026",
    "418-555-0142",
    "+1 581 555-0199",
    "Licence RBQ 1234-5678-9-01",
    "1234, rue des Érables",
    "RDV à 14 h 30",
    "un muret de 3 pieds",
    "Soumission SOU-2026-0106",
    "100 % satisfait",
    "10 cadres de porte",
    "",
  ])("« %s » = pas un prix", (t) => expect(contientUnPrix(t)).toBe(false));
});

describe("texteVisibleHtml", () => {
  const GABARIT = `<!doctype html><html><head><title>Exemple 2026</title><style>.x{width:100%;color:#1a1a1a} .p{padding:24px}</style></head>
<body><!-- 500 $ en commentaire --><table width="100%" style="max-width:600px"><tr><td class="p">Bonjour Julie,<br>votre soumission est prête : <a href="https://exemple.test/s/1?montant=5">voir</a>.</td></tr></table>
<script>var prix = "999 $";</script></body></html>`;

  it("un gabarit brandé sans montant visible n'est pas un prix (style, attributs, commentaires, script ignorés)", () => {
    const t = texteVisibleHtml(GABARIT);
    expect(t).toContain("Bonjour Julie");
    expect(contientUnPrix(t)).toBe(false);
  });
  it("un montant visible, même encodé (&nbsp;, &#36;), est vu", () => {
    expect(contientUnPrix(texteVisibleHtml("<p>Dépôt : 1&nbsp;000&nbsp;$</p>"))).toBe(true);
    expect(contientUnPrix(texteVisibleHtml("<p>Seulement &#36;500</p>"))).toBe(true);
  });
  it("texteDuCourriel = sujet + texte + HTML visible", () => {
    expect(contientUnPrix(texteDuCourriel({ subject: "Votre facture de 500 $", html: "<p>Bonjour</p>" }))).toBe(true);
    expect(contientUnPrix(texteDuCourriel({ subject: "Bonjour", text: "rien", html: GABARIT }))).toBe(false);
  });
});
