import { describe, expect, it } from "vitest";
import { instantQuebec } from "@/lib/fuseau-quebec";
import { DELAI_AVIS_MS, ROLES_FINANCE_RECUS, avisPermis, heureAvisPermise, ligneRecusAValider, texteAvis } from "./avis-regles";

describe("scanner : avis « reçus à valider » regroupé", () => {
  it("un seul avis pour plusieurs reçus, avec la part du terrain et du courriel", () => {
    expect(texteAvis({ total: 3, terrain: 2, courriel: 0 })?.titre).toBe("3 reçus à valider, dont 2 du terrain");
    expect(texteAvis({ total: 4, terrain: 1, courriel: 2 })?.titre).toBe("4 reçus à valider, dont 1 du terrain et 2 par courriel");
    expect(texteAvis({ total: 1, terrain: 0, courriel: 1 })?.titre).toBe("1 reçu à valider, dont 1 par courriel");
    expect(texteAvis({ total: 2, terrain: 0, courriel: 0 })?.titre).toBe("2 reçus à valider");
  });
  it("rien à valider : aucun avis", () => {
    expect(texteAvis({ total: 0, terrain: 0, courriel: 0 })).toBeNull();
  });
  it("jamais de montant dans l'avis", () => {
    const t = texteAvis({ total: 3, terrain: 2, courriel: 1 })!;
    expect(`${t.titre} ${t.corps}`).not.toMatch(/\$|\d+[,.]\d{2}/);
  });
});

describe("scanner : au plus un avis par heure", () => {
  const midi = instantQuebec(2026, 12, 17, 12, 0);
  it("premier avis : permis", () => {
    expect(avisPermis(midi, null)).toBe(true);
  });
  it("moins d'une heure après le dernier : refusé ; une heure ou plus : permis", () => {
    expect(avisPermis(midi, new Date(midi.getTime() - 59 * 60_000).toISOString())).toBe(false);
    expect(avisPermis(midi, new Date(midi.getTime() - 1_000).toISOString())).toBe(false);
    expect(avisPermis(midi, new Date(midi.getTime() - DELAI_AVIS_MS).toISOString())).toBe(true);
    expect(avisPermis(midi, new Date(midi.getTime() - 3 * DELAI_AVIS_MS).toISOString())).toBe(true);
  });
  it("valeur illisible : permis (on ne bloque pas la cloche pour toujours)", () => {
    expect(avisPermis(midi, "pas une date")).toBe(true);
  });
});

describe("scanner : heures de silence (Québec)", () => {
  it("entre 8 h et 20 h : permis, hiver comme été", () => {
    for (const [m, h] of [[12, 8], [12, 12], [12, 19], [7, 8], [7, 19]] as const) {
      expect(heureAvisPermise(instantQuebec(2026, m, 17, h, h === 19 ? 59 : 0)), `${m}/${h}`).toBe(true);
    }
  });
  it("de 20 h à 8 h : jamais, même sans avis récent", () => {
    for (const [m, h] of [[12, 20], [12, 23], [12, 0], [12, 7], [7, 20], [7, 7]] as const) {
      const t = instantQuebec(2026, m, 17, h, h === 7 ? 59 : 0);
      expect(heureAvisPermise(t), `${m}/${h}`).toBe(false);
      expect(avisPermis(t, null), `${m}/${h}`).toBe(false);
    }
  });
});

describe("tableau de bord : ligne « N reçus à valider »", () => {
  it("lien vers /scanner, singulier et pluriel", () => {
    expect(ligneRecusAValider(3, true)).toEqual({ texte: "3 reçus à valider", href: "/scanner" });
    expect(ligneRecusAValider(1, true)?.texte).toBe("1 reçu à valider");
  });
  it("zéro ou rôle sans accès au scanner : pas de ligne", () => {
    expect(ligneRecusAValider(0, true)).toBeNull();
    expect(ligneRecusAValider(5, false)).toBeNull();
  });
  it("seuls les rôles qui atteignent /scanner", () => {
    expect(ROLES_FINANCE_RECUS).toEqual(expect.arrayContaining(["SUPERADMIN", "ADMIN", "OFFICE", "COMPTABLE"]));
    expect(ROLES_FINANCE_RECUS).not.toContain("FIELD");
    expect(ROLES_FINANCE_RECUS).not.toContain("CHARGE_PROJET");
  });
});
