import { describe, expect, it } from "vitest";
import { courrielSoumission, textoSoumission } from "./soumission-courriel";
import { IDENTITE_OPERATRICE as R } from "@/lib/organisation/identites.test.data";

describe("courriel et texto de la soumission", () => {
  const c = courrielSoumission(R, { numero: "SOU-2026-0070", destNom: "Julie <Tremblay>", lien: "https://exemple.test/soumission/a/b" });
  it("lien de signature présent (bouton et lien à copier), signé Exemple, bon téléphone", () => {
    expect(c.sujet).toBe("Votre soumission SOU-2026-0070 — Exemple Construction");
    expect(c.html.match(/https:\/\/exemple\.test\/soumission\/a\/b/g)?.length).toBe(2);
    expect(c.html).toContain("<br/>Exemple<br/>");
    expect(c.html).toContain("418 555-0142");
    expect(c.html).not.toContain("555-0100");
    expect(c.html).toContain("Exemple Construction · 418 555-0142 · exemple-construction.ca</span>");
  });
  it("jamais de montant ; le nom du client ne peut pas injecter de HTML", () => {
    expect(c.html).not.toMatch(/\d\s?\$|\$\s?\d/);
    expect(c.html).toContain("Julie &lt;Tremblay&gt;");
  });
  it("texto : lien, aucun montant, mention du courriel seulement s'il est parti", () => {
    const t = textoSoumission(R, { prenom: "Julie", numero: "SOU-2026-0070", lien: "https://exemple.test/s" });
    expect(t).toContain("https://exemple.test/s");
    expect(t).not.toMatch(/\$|courriel/);
    expect(textoSoumission(R, { prenom: "Julie", numero: "N", lien: "L", aussiParCourriel: "j@x.ca" })).toContain("aussi envoyée par courriel à j@x.ca");
  });
});
