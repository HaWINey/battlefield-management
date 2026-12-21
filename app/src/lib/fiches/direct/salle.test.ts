import { describe, expect, it } from "vitest";
import { phrasePresence, PRESENCE_EXPIRE_MS, Salle, TAILLE_TAMPON } from "./salle";
import type { Operation } from "./fusion";

const op = (i: number): Operation => ({ id: `op-${String(i).padStart(6, "0")}`, h: { t: 1000 + i, n: 0, app: "A" }, type: "champ", objet: "piece", champ: "nom", valeur: `n${i}` });

describe("tampon des opérations", () => {
  it("numérote, ignore les doublons, rend ce qui manque", () => {
    const s = new Salle("e1", 0);
    expect(s.ajouter([op(1), op(2)], 1).map((x) => x.seq)).toEqual([1, 2]);
    expect(s.ajouter([op(2), op(3)], 2).map((x) => x.seq)).toEqual([3]);
    expect(s.depuis("e1", 1)).toEqual({ ops: [{ seq: 2, op: op(2) }, { seq: 3, op: op(3) }] });
    expect(s.depuis("e1", 3)).toEqual({ ops: [] });
  });
  it("trou : autre époque (serveur redémarré), numéro du futur, tampon dépassé", () => {
    const s = new Salle("e1", 0);
    s.ajouter(Array.from({ length: TAILLE_TAMPON + 10 }, (_, i) => op(i)), 1);
    expect(s.depuis("e0", 5)).toEqual({ trou: true });
    expect(s.depuis("e1", s.numero + 1)).toEqual({ trou: true });
    expect(s.depuis("e1", 3)).toEqual({ trou: true });
    expect("ops" in s.depuis("e1", 10)).toBe(true);
  });
});

describe("présence", () => {
  it("marque, signale les changements, expire, trie terrain d'abord", () => {
    const s = new Salle("e1", 0);
    expect(s.marquer({ appareil: "b", userId: "u2", nom: "L'admin", cible: null, role: "bureau" }, 0)).toBe(true);
    expect(s.marquer({ appareil: "a", userId: "u1", nom: "Jean", cible: "Mur 3", role: "terrain" }, 0)).toBe(true);
    expect(s.marquer({ appareil: "a", userId: "u1", nom: "Jean", cible: "Mur 3", role: "terrain" }, 1000)).toBe(false);
    expect(s.presents(1000).map((p) => p.nom)).toEqual(["Jean", "L'admin"]);
    expect(s.presents(1000)[0]).not.toHaveProperty("userId");
    expect(s.presents(PRESENCE_EXPIRE_MS + 500).map((p) => p.nom)).toEqual(["Jean"]);
    expect(s.quitter("a", 2000)).toBe(true);
    expect(s.inactive(2000 + 10, 5)).toBe(true);
  });
  it("phrases", () => {
    expect(phrasePresence({ nom: "Jean", cible: "Mur 3", role: "terrain" })).toBe("Jean mesure le mur 3");
    expect(phrasePresence({ nom: "Jean", cible: "Hauteur du plafond", role: "terrain" })).toBe("Jean mesure la hauteur du plafond");
    expect(phrasePresence({ nom: "L'admin", cible: null, role: "bureau" })).toBe("L'admin regarde depuis le bureau");
    expect(phrasePresence({ nom: "", cible: null, role: "terrain" })).toBe("Quelqu'un est sur le relevé");
  });
});
