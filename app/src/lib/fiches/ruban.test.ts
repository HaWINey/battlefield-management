import { describe, expect, it } from "vitest";
import { cibleSuivante, cibleVoisine, comparerRemesure, lireRuban, normaliserRuban, reparerDisposition, TamponRuban, valeurEtonnante } from "./ruban";

describe("lireRuban — formats qu'un ruban en mode clavier peut taper", () => {
  const cas: [string, number][] = [
    ["12 3/16", 310], ['12-3/16"', 310], ["12 3/16 in", 310], ["12.19", 310], ["12,19", 310],
    ["4' 0-3/16\"", 1224], ["4'-0 3/16\"", 1224], ["4 ft 0 3/16 in", 1224], ["4' 0\"", 1219], ["4.016 ft", 1224],
    ["1224.5 mm", 1225], ["1224,5mm", 1225], ["122.45 cm", 1225], ["1.2245 m", 1225],
    ["48 3/16;", 1224], ["48 3/16,", 1224], ["48 3/16\t", 1224], ["  48 3/16\r\n", 1224],
    ["3/4", 19], ['0 3/4"', 19],
  ];
  it.each(cas)("%s → %d mm", (texte, mm) => expect(lireRuban(texte)?.mm).toBe(mm));

  it("nombre sans unité : suit le réglage", () => {
    expect(lireRuban("1224.5", "mm")?.mm).toBe(1225);
    expect(lireRuban("122.45", "cm")?.mm).toBe(1225);
    expect(lireRuban("1.2245", "m")?.mm).toBe(1225);
    expect(lireRuban("4.016", "pi")?.mm).toBe(1224);
    expect(lireRuban("48.19", "po")?.mm).toBe(1224);
    expect(lireRuban("48.19", "mm")?.uniteSupposee).toBe(true);
  });
  it("une unité reçue l'emporte sur le réglage", () => {
    expect(lireRuban("48 3/16 in", "mm")?.mm).toBe(1224);
    expect(lireRuban("1224 mm", "po")).toMatchObject({ mm: 1224, uniteSupposee: false });
  });
  it("illisible ou vide → null", () => {
    for (const t of ["", "   ", "abc", "12 3/0", ";", "0"]) expect(lireRuban(t)).toBeNull();
  });
});

describe("claviers d'appareil réglés en français", () => {
  it("français du Canada : é = /, è = ', È = \"", () => {
    expect(reparerDisposition("12 3é16")).toBe("12 3/16");
    expect(lireRuban("4è 0 3é16È")?.mm).toBe(1224);
  });
  it("AZERTY sans majuscule : la rangée des chiffres", () => {
    expect(reparerDisposition("&éç")).toBe("129");
    expect(lireRuban("&ééç", "mm")?.mm).toBe(1229);
  });
  it("ne touche pas un texte déjà correct", () => expect(normaliserRuban("12' 7 1/2\"")).toBe("12' 7 1/2\""));
});

describe("TamponRuban", () => {
  const taper = (t: TamponRuban, texte: string, pas: number, t0 = 0) => [...texte].forEach((c, i) => t.pousser(c, t0 + i * pas));
  it("rafale d'appareil terminée par Entrée", () => {
    const t = new TamponRuban();
    taper(t, "48 3/16", 8);
    expect(t.pousser("Enter", 80)).toEqual({ brut: "48 3/16", appareil: true });
    expect(t.enCours).toBe("");
  });
  it("frappe lente = un humain", () => {
    const t = new TamponRuban();
    taper(t, "48", 300);
    expect(t.pousser("Tab", 900)).toEqual({ brut: "48", appareil: false });
  });
  it("fin seule, touches de contrôle : ignorées", () => {
    const t = new TamponRuban();
    expect(t.pousser("Enter", 0)).toBe("ignore");
    expect(t.pousser("Shift", 0)).toBe("ignore");
  });
  it("retour arrière et longue pause", () => {
    const t = new TamponRuban();
    taper(t, "489", 8);
    t.pousser("Backspace", 30);
    expect(t.enCours).toBe("48");
    t.pousser("7", 9000);
    expect(t.enCours).toBe("7");
  });
  it("fin « aucune » : vider après le silence", () => {
    const t = new TamponRuban();
    taper(t, "1224.5 mm", 8);
    expect(t.vider()).toEqual({ brut: "1224.5 mm", appareil: true });
    expect(t.vider()).toBeNull();
  });
});

describe("relevé guidé", () => {
  const c = (cle: string, mesuree = false) => ({ cle, mesuree });
  it("avance à la prochaine cible non mesurée, en boucle", () => {
    const cibles = [c("a", true), c("b"), c("c", true), c("d"), c("plafond")];
    expect(cibleSuivante(cibles, null)).toBe("b");
    expect(cibleSuivante(cibles, "b")).toBe("d");
    expect(cibleSuivante(cibles, "plafond")).toBe("b");
    expect(cibleSuivante([c("a", true), c("b", true)], "a")).toBeNull();
    expect(cibleSuivante([c("a")], "a")).toBeNull();
    expect(cibleSuivante([], null)).toBeNull();
  });
  it("flèches : voisine en boucle", () => {
    const cibles = [c("a"), c("b"), c("c")];
    expect(cibleVoisine(cibles, "c", 1)).toBe("a");
    expect(cibleVoisine(cibles, "a", -1)).toBe("c");
    expect(cibleVoisine(cibles, null, 1)).toBe("a");
  });
  it("même cote reprise", () => {
    expect(comparerRemesure(null, 3000)).toEqual({ cas: "premiere", mm: 3000 });
    expect(comparerRemesure(3000, 3002)).toEqual({ cas: "concorde", mm: 3001, ecartMm: 2 });
    expect(comparerRemesure(3000, 3050)).toEqual({ cas: "differe", mm: 3050, ecartMm: 50 });
  });
  it("valeurs étonnantes", () => {
    expect(valeurEtonnante("mur", 3000)).toBeNull();
    expect(valeurEtonnante("mur", 30)).toMatch(/2 po/);
    expect(valeurEtonnante("mur", 30_000)).toMatch(/60 pi/);
    expect(valeurEtonnante("plafond", 2440)).toBeNull();
    expect(valeurEtonnante("plafond", 300)).toMatch(/6 pi/);
  });
});
