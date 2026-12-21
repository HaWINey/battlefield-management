import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { DUREE_INVITATION_MS, empreinteJeton, erreurMotDePasse, etatInvitation, jetonBienForme, lienInvitation, nouveauJeton } from "./invitation";
import { courrielAvis, courrielInvitation } from "./invitation-courriel";

const t0 = new Date("2026-11-17T12:00:00Z");

describe("T13.5 — jeton d'invitation", () => {
  it("aléatoire, bien formé, seule l'empreinte sha256 est stockée", () => {
    const a = nouveauJeton(t0);
    const b = nouveauJeton(t0);
    expect(a.jeton).not.toBe(b.jeton);
    expect(jetonBienForme(a.jeton)).toBe(true);
    expect(a.empreinte).toBe(createHash("sha256").update(a.jeton).digest("hex"));
    expect(a.empreinte).toBe(empreinteJeton(a.jeton));
    expect(a.empreinte).not.toContain(a.jeton);
    expect(lienInvitation(a.jeton)).toMatch(new RegExp(`/invitation/${a.jeton}$`));
  });
  it("refuse les jetons mal formés", () => {
    for (const j of ["", "court", "a".repeat(65), "../../etc/passwd-aaaaaaaaaaaaaaaaaaaaaaaaaa", "x y".repeat(12), null, 42]) expect(jetonBienForme(j)).toBe(false);
  });
  it("expire après 72 h", () => {
    const { expireLe } = nouveauJeton(t0);
    expect(DUREE_INVITATION_MS).toBe(72 * 3600_000);
    expect(expireLe.getTime() - t0.getTime()).toBe(72 * 3600_000);
    expect(etatInvitation({ expireLe, utiliseLe: null }, new Date(expireLe.getTime() - 1))).toBe("EN_ATTENTE");
    expect(etatInvitation({ expireLe, utiliseLe: null }, expireLe)).toBe("EXPIREE");
    expect(etatInvitation({ expireLe, utiliseLe: null }, new Date(expireLe.getTime() + 1))).toBe("EXPIREE");
  });
  it("usage unique : un jeton utilisé n'est plus jamais en attente (même avant l'expiration)", () => {
    const { expireLe } = nouveauJeton(t0);
    expect(etatInvitation({ expireLe, utiliseLe: t0 }, t0)).toBe("ACCEPTEE");
    expect(etatInvitation({ expireLe, utiliseLe: t0 }, new Date(expireLe.getTime() + 1))).toBe("ACCEPTEE");
  });
  it("règles de mot de passe existantes (12 caractères, confirmation)", () => {
    expect(erreurMotDePasse("court", "court")).toMatch(/12/);
    expect(erreurMotDePasse("assez-long-123", "autre-chose-12")).toMatch(/identiques/);
    expect(erreurMotDePasse("assez-long-123", "assez-long-123")).toBeNull();
  });
});

describe("T13.5 — courriels (R23 : neutres « Battlefield », jamais Exemple)", () => {
  const lien = "https://exemple.test/invitation/abc";
  const inv = courrielInvitation({ nom: "Julie Test", organisation: "Toitures Exemple", lien, heures: 72, urlConnexion: "https://exemple.test/login" });
  const avis = courrielAvis({ nom: "Julie Test", organisation: "Toitures Exemple", urlConnexion: "https://exemple.test/login" });
  it("aucune mention de Exemple ni de son identité, aucun prix", () => {
    for (const c of [inv, avis]) {
      const tout = `${c.subject}\n${c.text}\n${c.html}`;
      expect(tout).not.toMatch(/exemple construction|1234-5678/i);
      expect(tout).not.toMatch(/\$|prix|\d+[,.]\d{2}\s*\$/i);
      expect(tout).toContain("Battlefield");
      expect(tout).toContain("Toitures Exemple");
    }
  });
  it("l'invitation inclut le lien (texte et HTML) et sa durée ; l'avis n'en a pas", () => {
    expect(inv.text).toContain(lien);
    expect(inv.html).toContain(`href="${lien}"`);
    expect(inv.text).toContain("72 h");
    expect(avis.text).not.toContain("/invitation/");
  });
  it("échappe le HTML des noms", () => {
    const c = courrielInvitation({ nom: "<script>x</script>", organisation: "A & B", lien, heures: 72, urlConnexion: "https://exemple.test/login" });
    expect(c.html).not.toContain("<script>");
    expect(c.html).toContain("A &amp; B");
  });
});

describe("Audit C1 — courriel d'invitation d'un compte existant (même gabarit)", () => {
  it("le lien sert à accepter, connecté à son compte : jamais « choisir un mot de passe »", async () => {
    const { courrielInvitationEmploye } = await import("./invitation-courriel");
    const base = { nom: "Léa", organisation: "Toitures X", invitePar: "Jean", lien: "https://exemple.invalid/invitation/abc", heures: 72, urlConnexion: "https://exemple.invalid/login" };
    const c = courrielInvitationEmploye({ ...base, compteExistant: true });
    expect(c.subject).toBe(courrielInvitationEmploye(base).subject);
    expect(c.text).toContain(base.lien);
    expect(c.text).toMatch(/Acceptez l'invitation/);
    expect(c.text + c.html).not.toMatch(/mot de passe/i);
    expect(courrielInvitationEmploye(base).text).toMatch(/Choisissez votre mot de passe/);
  });
});
