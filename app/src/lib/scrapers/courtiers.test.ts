import { describe, expect, it } from "vitest";
import { lireFiche } from "./courtiers";

// Carte fictive (même structure HTML que le répertoire Royal LePage) : le courriel et le nom sont dans la même balise.
const carteRlp = `<li class="card-group__item"><div class="card card--agent-card"><div class="card__body">
<figure><a href="/fr/agent/quebec/quebec/marc-essai/99999/"><img alt="Marc Essai" src="x.jpg"/></a></figure>
<div class="agent-info"><a href="#"><h2>Marc Essai</h2></a> <span class="agent-info__title">Courtier Immobilier</span>
<span class="agent-info__brokerage"><a href="#">Royal LePage Exemple</a></span>
<span class="agent-info__brokerage-address">100-1000 boul. Exemple<br/>Québec (Charlesbourg), QC G1A 1A1</span>
<div class="agent-info__contact-info"><p class="phone phone--office"><span>Direct</span><a href="#">418.555.1151</a></p>
<p class="phone phone--fax"><span>Télécopieur</span><a href="#">418.555.7079</a></p>
<p class="phone phone--mobile"><span>Mobile</span><a href="#">418.555.1738</a></p></div></div></div>
<footer class="card__footer"><span class="button" data-email-address="courtier1@exemple.ca" data-person-id="99999" data-person-name="Marc Essai">Contacter</span></footer></div></li>`;

describe("lireFiche", () => {
  it("lit nom, cellulaire, agence et ville d'une carte Royal LePage", () => {
    const balise = carteRlp.slice(carteRlp.indexOf("<span class=\"button\""), carteRlp.indexOf(">Contacter") + 1);
    expect(lireFiche(carteRlp, "courtier1@exemple.ca", balise)).toEqual({
      nom: "Marc Essai",
      phone: "418.555.1738",
      agence: "Royal LePage Exemple",
      ville: "Québec",
    });
  });

  it("ignore le télécopieur et prend le titre comme nom sur une page d'équipe simple", () => {
    const html = `<div class="membre"><h3>Marie-Ève Tremblay</h3><p>Courtière immobilière résidentielle</p>
      <p>Télécopieur : 418 555-0000</p><p>Cellulaire : 581 555-1234</p>
      <p>RE/MAX 1er Choix, Lévis, QC</p><a href="mailto:met@exemple.ca">met@exemple.ca</a></div>`;
    const f = lireFiche(html, "met@exemple.ca");
    expect(f.nom).toBe("Marie-Ève Tremblay");
    expect(f.phone).toBe("581 555-1234");
    expect(f.agence).toMatch(/^RE\/MAX 1er Choix/);
    expect(f.ville).toBe("Lévis");
  });

  it("n'invente pas de nom avec un titre générique", () => {
    const f = lireFiche(`<h2>Notre équipe de courtiers</h2><p>info@agence.ca</p>`, "info@agence.ca");
    expect(f.nom).toBeNull();
  });
});
