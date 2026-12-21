import { describe, expect, it } from "vitest";
import {
  cleDeIdAuthjs,
  courrielVerifie,
  decisionCompte,
  decisionInvitation,
  DUREE_PREUVE_MS,
  etapeApresFournisseur,
  fournisseursDeLaListe,
  lirePreuve,
  LOCATAIRE_MICROSOFT_PERSONNEL,
  MESSAGE_AUCUN_COMPTE,
  MESSAGE_PLATEFORME,
  messageRefus,
  normaliserCourriel,
  preuveAcceptee,
  signerPreuve,
} from "./fournisseurs-regles";

const SECRET = "secret-de-test-tres-long";
const T0 = 1_800_000_000_000;

describe("fournisseurs d'identité — liste active", () => {
  it("vide ou absente = aucun fournisseur (la mise en ligne ne change rien)", () => {
    expect(fournisseursDeLaListe(undefined)).toEqual([]);
    expect(fournisseursDeLaListe("")).toEqual([]);
  });
  it("ordre d'affichage fixe, inconnus ignorés, sans doublon", () => {
    expect(fournisseursDeLaListe(" Apple, google ,github,google ")).toEqual(["google", "apple"]);
    expect(fournisseursDeLaListe("microsoft")).toEqual(["microsoft"]);
  });
  it("id Auth.js ↔ clé", () => {
    expect(cleDeIdAuthjs("microsoft-entra-id")).toBe("microsoft");
    expect(cleDeIdAuthjs("credentials")).toBeNull();
  });
});

describe("courriel vérifié exigé", () => {
  it("Google : email_verified === true seulement", () => {
    expect(courrielVerifie("google", { email: " Jean@Exemple.COM ", email_verified: true })).toEqual({ ok: true, courriel: "jean@exemple.com" });
    expect(courrielVerifie("google", { email: "jean@exemple.com", email_verified: false })).toEqual({ ok: false, motif: "courriel_non_verifie" });
    expect(courrielVerifie("google", { email: "jean@exemple.com" })).toEqual({ ok: false, motif: "courriel_non_verifie" });
    expect(courrielVerifie("google", { email_verified: true })).toEqual({ ok: false, motif: "courriel_non_verifie" });
  });
  it("Microsoft : revendication vérifiée ou compte personnel ; jamais preferred_username", () => {
    expect(courrielVerifie("microsoft", { email: "a@b.ca", email_verified: true }).ok).toBe(true);
    expect(courrielVerifie("microsoft", { email: "a@b.ca", xms_edov: true }).ok).toBe(true);
    expect(courrielVerifie("microsoft", { email: "a@outlook.com", tid: LOCATAIRE_MICROSOFT_PERSONNEL }).ok).toBe(true);
    // Compte professionnel sans revendication vérifiée : refusé (courriel modifiable par l'administrateur du locataire).
    expect(courrielVerifie("microsoft", { email: "patron@exemple-construction.ca", tid: "autre-locataire" })).toEqual({ ok: false, motif: "courriel_non_verifie" });
    expect(courrielVerifie("microsoft", { preferred_username: "patron@exemple-construction.ca", email_verified: true })).toEqual({ ok: false, motif: "courriel_non_verifie" });
  });
  it("Apple : email_verified (booléen ou « true ») ; relais privé refusé avec un message clair", () => {
    expect(courrielVerifie("apple", { email: "a@icloud.com", email_verified: "true" }).ok).toBe(true);
    expect(courrielVerifie("apple", { email: "a@icloud.com", email_verified: "false" }).ok).toBe(false);
    expect(courrielVerifie("apple", { email: "xyz@privaterelay.appleid.com", email_verified: true })).toEqual({ ok: false, motif: "relais_apple" });
    expect(messageRefus("relais_apple")).toMatch(/vraie adresse courriel/);
  });
  it("normalisation : minuscules, sans espaces ; forme invalide = null", () => {
    expect(normaliserCourriel("  Marie.Essai @Gmail.com ")).toBe("marie.essai@gmail.com");
    expect(normaliserCourriel("pas-un-courriel")).toBeNull();
    expect(normaliserCourriel(42)).toBeNull();
  });
});

describe("rattachement au compte", () => {
  const compte = { id: "u1", active: true, role: "OFFICE", platformRole: null };
  it("compte actif = rattaché par courriel", () => {
    expect(decisionCompte(compte)).toEqual({ ok: true, userId: "u1" });
  });
  it("inconnu ou désactivé : même refus, aucun compte créé (pas de fuite d'existence)", () => {
    expect(decisionCompte(null)).toEqual({ ok: false, motif: "inconnu" });
    expect(decisionCompte({ ...compte, active: false })).toEqual({ ok: false, motif: "inconnu" });
    expect(messageRefus("inconnu")).toBe(MESSAGE_AUCUN_COMPTE);
  });
  it("compte de la plateforme refusé : mot de passe + code seulement", () => {
    expect(decisionCompte({ ...compte, role: "SUPERADMIN", platformRole: "SUPER_ADMIN" })).toEqual({ ok: false, motif: "plateforme" });
    expect(messageRefus("plateforme")).toBe(MESSAGE_PLATEFORME);
  });
  it("sous-traitant : rattaché (le provider Credentials l'envoie au portail ; entreprise suspendue = refus là-bas)", () => {
    expect(decisionCompte({ ...compte, role: "SOUS_TRAITANT" })).toEqual({ ok: true, userId: "u1" });
  });
});

describe("invitation", () => {
  const inv = { userId: "u9", courriel: "Nouveau@Exemple.com", compteExistant: false };
  it("sans invitation valide : refus", () => {
    expect(decisionInvitation(null, "nouveau@exemple.com")).toEqual({ ok: false, motif: "invitation_invalide" });
  });
  it("courriel différent de celui de l'invitation : refus clair", () => {
    expect(decisionInvitation(inv, "autre@exemple.com")).toEqual({ ok: false, motif: "invitation_autre_courriel" });
    expect(messageRefus("invitation_autre_courriel", "Google")).toMatch(/n'est pas celle de l'invitation/);
  });
  it("même courriel (normalisé) : nouveau compte ou compte existant", () => {
    expect(decisionInvitation(inv, "nouveau@exemple.com")).toEqual({ ok: true, mode: "nouveau", userId: "u9" });
    expect(decisionInvitation({ ...inv, compteExistant: true }, "nouveau@exemple.com")).toEqual({ ok: true, mode: "existant", userId: "u9" });
  });
});

describe("second facteur jamais contourné", () => {
  it("2FA active : l'étape du code est affichée d'emblée", () => {
    expect(etapeApresFournisseur(true)).toBe("code");
    expect(etapeApresFournisseur(false)).toBe("auto");
  });
  it("la preuve ne porte que l'identité (pas de « code déjà vérifié ») : le provider Credentials redemande le code", () => {
    const p = lirePreuve(signerPreuve({ userId: "u1", courriel: "a@b.ca", fournisseur: "google", exp: T0 + 1000 }, SECRET), SECRET, T0);
    expect(p).toEqual({ userId: "u1", courriel: "a@b.ca", fournisseur: "google", exp: T0 + 1000 });
    expect(Object.keys(p!)).toEqual(["userId", "courriel", "fournisseur", "exp"]);
  });
  it("preuve falsifiée, expirée, trop longue ou mauvais secret : refusée", () => {
    const j = signerPreuve({ userId: "u1", courriel: "a@b.ca", fournisseur: "google", exp: T0 + 1000 }, SECRET);
    expect(lirePreuve(j, "autre-secret", T0)).toBeNull();
    expect(lirePreuve(j, SECRET, T0 + 1000)).toBeNull();
    expect(lirePreuve(j, undefined, T0)).toBeNull();
    const [charge, sig] = j.split(".");
    const autre = Buffer.from(JSON.stringify({ u: "u2", c: "a@b.ca", f: "google", e: T0 + 1000 })).toString("base64url");
    expect(lirePreuve(`${autre}.${sig}`, SECRET, T0)).toBeNull();
    expect(lirePreuve(`${charge}.${sig}.x`, SECRET, T0)).toBeNull();
    const lointaine = signerPreuve({ userId: "u1", courriel: "a@b.ca", fournisseur: "google", exp: T0 + DUREE_PREUVE_MS * 10 }, SECRET);
    expect(lirePreuve(lointaine, SECRET, T0)).toBeNull();
  });
  it("preuve acceptée seulement pour le même compte actif, jamais un compte de la plateforme", () => {
    const p = { userId: "u1", courriel: "a@b.ca", fournisseur: "google" as const, exp: T0 };
    const u = { id: "u1", email: "A@b.ca", active: true, platformRole: null };
    expect(preuveAcceptee(p, u)).toBe(true);
    expect(preuveAcceptee(p, { ...u, id: "u2" })).toBe(false);
    expect(preuveAcceptee(p, { ...u, email: "c@b.ca" })).toBe(false);
    expect(preuveAcceptee(p, { ...u, active: false })).toBe(false);
    expect(preuveAcceptee(p, { ...u, platformRole: "SUPER_ADMIN" })).toBe(false);
  });
});
