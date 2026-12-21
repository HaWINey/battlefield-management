import { describe, expect, it } from "vitest";
import { MAX_OCTETS_JETON, SEUIL_UN_BLOC, commandeEnvoi, decisionSuite, demandeValide, empreinteJeton, jetonValide, nomApercu, nomDepuisUrl } from "./televersement-regles";

describe("demandeValide", () => {
  const base = { nom: "Rose_Visite_terrain_9x16.mp4", mime: "video/mp4", taille: 12_000_000 };
  it("accepte une vidéo ordinaire", () => {
    expect(demandeValide(base)).toEqual({ ok: true, demande: { ...base, sha256: null } });
  });
  it("ne garde que le nom du fichier (jamais un chemin)", () => {
    const r = demandeValide({ ...base, nom: "../../etc/Exemple.mp4" });
    expect(r.ok && r.demande.nom).toBe("Exemple.mp4");
  });
  it("refuse au-delà de 300 Mo, et accepte pile 300 Mo", () => {
    expect(demandeValide({ ...base, taille: MAX_OCTETS_JETON }).ok).toBe(true);
    expect(demandeValide({ ...base, taille: MAX_OCTETS_JETON + 1 }).ok).toBe(false);
  });
  it("refuse un type non permis", () => {
    for (const mime of ["video/webm", "text/html", "application/pdf", "image/svg+xml", ""]) expect(demandeValide({ ...base, mime }).ok).toBe(false);
  });
  it("refuse une taille nulle, négative ou non entière", () => {
    for (const taille of [0, -5, 1.5, Number.NaN]) expect(demandeValide({ ...base, taille }).ok).toBe(false);
  });
  it("sha256 : 64 caractères hexadécimaux, mis en minuscules ; sinon refus", () => {
    const h = "A".repeat(64);
    const r = demandeValide({ ...base, sha256: h });
    expect(r.ok && r.demande.sha256).toBe("a".repeat(64));
    expect(demandeValide({ ...base, sha256: "abc" }).ok).toBe(false);
  });
  it("refuse un nom vide ou avec des caractères de contrôle", () => {
    expect(demandeValide({ ...base, nom: "  " }).ok).toBe(false);
    expect(demandeValide({ ...base, nom: "a\nb.mp4" }).ok).toBe(false);
  });
});

describe("jeton", () => {
  it("valide seulement le bon jeton", () => {
    const e = empreinteJeton("secret-123");
    expect(jetonValide("secret-123", e)).toBe(true);
    expect(jetonValide("secret-124", e)).toBe(false);
    expect(jetonValide("", e)).toBe(false);
  });
  it("l'empreinte ne contient pas le jeton", () => expect(empreinteJeton("secret-123")).not.toContain("secret"));
});

describe("commandeEnvoi", () => {
  const url = "https://exemple.test/api/televersement/abc/def";
  it("un seul curl jusqu'au seuil", () => {
    expect(commandeEnvoi("Exemple.mp4", url, SEUIL_UN_BLOC)).toBe(`curl -sS -X PUT --data-binary @'Exemple.mp4' "${url}"`);
  });
  it("morceaux au-delà du seuil, envoyés à la suite", () => {
    const c = commandeEnvoi("Exemple.mp4", url, SEUIL_UN_BLOC + 1);
    expect(c).toContain("split -b 50M");
    expect(c).toContain(`"${url}?debut=$o"`);
  });
  it("un nom avec une apostrophe ne casse pas la commande", () => {
    expect(commandeEnvoi("L'été.mp4", url, 10)).toContain(`@'L'\\''été.mp4'`);
  });
});

describe("decisionSuite", () => {
  it("le morceau attendu est écrit, un autre est refusé, un envoi complet est fermé", () => {
    expect(decisionSuite(0, 0, 100)).toBe("ecrire");
    expect(decisionSuite(50, 50, 100)).toBe("ecrire");
    expect(decisionSuite(50, 0, 100)).toBe("hors-ordre");
    expect(decisionSuite(50, 60, 100)).toBe("hors-ordre");
    expect(decisionSuite(100, 100, 100)).toBe("complet");
  });
});

describe("noms", () => {
  it("image d'aperçu", () => {
    expect(nomApercu("Rose_Visite_terrain_9x16.mp4")).toBe("Rose_Visite_terrain_9x16 (aperçu).jpg");
    expect(nomApercu(".mp4")).toBe("video (aperçu).jpg");
  });
  it("fichier importé d'un lien", () => {
    expect(nomDepuisUrl(new URL("https://exemple.test/videos/Avant%20travaux.mp4?x=1"), "video/mp4")).toBe("Avant travaux.mp4");
    expect(nomDepuisUrl(new URL("https://exemple.test/"), "video/quicktime")).toBe("fichier.mov");
    expect(nomDepuisUrl(new URL("https://exemple.test/telecharger"), "image/png")).toBe("telecharger.png");
    expect(nomDepuisUrl(new URL("https://exemple.test/a.mp4"), "video/mp4", "Mon titre")).toBe("Mon titre.mp4");
  });
});
