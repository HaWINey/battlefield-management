import { describe, expect, it } from "vitest";
import {
  appliquer, appliquerTout, comparerHorloges, conflits, estVivant, etatVide, fusionnerEtats, fusionnerSuites, recevoirHorloge, tic,
  validerOperation, valeurObjet, type EtatDirect, type Horloge, type Operation,
} from "./fusion";
import { ABSENT, appliquerEffets, diffSaisies, ordonnerMurs, renommerRefs, type Changement } from "./saisie";
import type { FicheSaisie, MurSaisie } from "@/lib/fiches/types";

const H = (t: number, app = "A", n = 0): Horloge => ({ t, n, app });
let compteur = 0;
const id = () => `op-${String(++compteur).padStart(6, "0")}`;
const champ = (h: Horloge, objet: string, c: string, valeur: unknown, auteur?: string): Operation => ({ id: id(), h, type: "champ", objet, champ: c, valeur, ...(auteur ? { auteur } : {}) });
const ajout = (h: Horloge, objet: string, valeur: Record<string, unknown>): Operation => ({ id: id(), h, type: "ajout", objet, valeur });
const retrait = (h: Horloge, objet: string, auteur?: string): Operation => ({ id: id(), h, type: "retrait", objet, ...(auteur ? { auteur } : {}) });

/** Vue comparable d'un état (registres + existence). */
const vue = (e: EtatDirect) => {
  const objets = new Set([...Object.keys(e.registres), ...Object.keys(e.vie)]);
  return Object.fromEntries([...objets].sort().map((o) => [o, { vivant: estVivant(e, o), valeur: valeurObjet(e, o) }]));
};
function permutations<T>(l: T[]): T[][] {
  if (l.length <= 1) return [l];
  return l.flatMap((x, i) => permutations([...l.slice(0, i), ...l.slice(i + 1)]).map((p) => [x, ...p]));
}

describe("horloges", () => {
  it("ordre total : temps, compteur, appareil", () => {
    expect(comparerHorloges(H(1), H(2))).toBe(-1);
    expect(comparerHorloges(H(2, "A", 1), H(2, "A", 0))).toBe(1);
    expect(comparerHorloges(H(2, "A"), H(2, "B"))).toBe(-1);
    expect(comparerHorloges(H(2, "B"), H(2, "B"))).toBe(0);
  });
  it("tic ne recule jamais, même si l'horloge de l'appareil recule", () => {
    const a = tic(null, 1000, "A");
    const b = tic(a, 900, "A");
    expect(comparerHorloges(b, a)).toBe(1);
    expect(tic(b, 2000, "A")).toEqual({ t: 2000, n: 0, app: "A" });
  });
  it("après réception d'un appareil en avance, la prochaine opération locale passe après", () => {
    const loc = tic(null, 1000, "A");
    const apres = recevoirHorloge(loc, H(5000, "B", 3), 1100, "A");
    expect(comparerHorloges(apres, H(5000, "B", 3))).toBe(1);
    expect(comparerHorloges(tic(apres, 1200, "A"), H(5000, "B", 3))).toBe(1);
  });
});

describe("dernière écriture gagne PAR CHAMP", () => {
  it("deux personnes, deux champs du même mur : les deux restent", () => {
    const ops = [champ(H(10, "A"), "mur:m1", "longueur", { mm: 3000, etat: "CONFIRMEE" }), champ(H(11, "B"), "mur:m1", "hauteur", { mm: 2400, etat: "CONFIRMEE" })];
    const { etat } = appliquerTout(etatVide(), ops);
    expect(valeurObjet(etat, "mur:m1")).toEqual({ longueur: { mm: 3000, etat: "CONFIRMEE" }, hauteur: { mm: 2400, etat: "CONFIRMEE" } });
  });
  it("même champ : la plus récente gagne, peu importe l'ordre d'arrivée", () => {
    const vieille = champ(H(10, "B"), "mur:m1", "longueur", { mm: 1 });
    const neuve = champ(H(20, "A"), "mur:m1", "longueur", { mm: 2 });
    const r1 = appliquerTout(etatVide(), [vieille, neuve]);
    const r2 = appliquerTout(etatVide(), [neuve, vieille]);
    expect(valeurObjet(r1.etat, "mur:m1").longueur).toEqual({ mm: 2 });
    expect(vue(r1.etat)).toEqual(vue(r2.etat));
    expect(r2.effets).toHaveLength(1); // la vieille arrivée après ne change rien à l'écran
  });
  it("égalité de temps : départagée par l'appareil (même résultat partout)", () => {
    const a = champ(H(10, "A"), "piece", "nom", "Cuisine");
    const b = champ(H(10, "B"), "piece", "nom", "Cuisine d'été");
    expect(valeurObjet(appliquerTout(etatVide(), [a, b]).etat, "piece").nom).toBe("Cuisine d'été");
    expect(valeurObjet(appliquerTout(etatVide(), [b, a]).etat, "piece").nom).toBe("Cuisine d'été");
  });
});

describe("suppression contre modification (règle écrite dans fusion.ts)", () => {
  const ajoutF = ajout(H(5, "A"), "el:f1", { type: "FENETRE", largeur: { mm: 900 } });
  it("retrait PUIS modification plus récente : l'objet reste retiré, la modification est gardée et signalée", () => {
    const ret = retrait(H(10, "A"), "el:f1", "L'admin");
    const mod = champ(H(12, "B"), "el:f1", "largeur", { mm: 914 }, "Jean");
    for (const ordre of permutations([ajoutF, ret, mod])) {
      const { etat } = appliquerTout(etatVide(), ordre);
      expect(estVivant(etat, "el:f1")).toBe(false);
      expect(conflits(etat)).toEqual([{ objet: "el:f1", champ: "largeur", auteur: "Jean", retirePar: "L'admin" }]);
    }
  });
  it("modification plus ancienne que le retrait : retiré, aucun conflit", () => {
    const mod = champ(H(7, "B"), "el:f1", "largeur", { mm: 914 });
    const ret = retrait(H(10, "A"), "el:f1");
    const { etat } = appliquerTout(etatVide(), [ret, mod, ajoutF]);
    expect(estVivant(etat, "el:f1")).toBe(false);
    expect(conflits(etat)).toEqual([]);
  });
  it("la modification d'un objet retiré ne change pas l'écran (effet « masque »)", () => {
    const e1 = appliquerTout(etatVide(), [ajoutF, retrait(H(10, "A"), "el:f1")]).etat;
    expect(appliquer(e1, champ(H(12, "B"), "el:f1", "largeur", { mm: 1 })).effet.t).toBe("masque");
  });
  it("seul un NOUVEL ajout plus récent fait revivre, avec la valeur la plus récente de chaque champ", () => {
    const ret = retrait(H(10, "A"), "el:f1");
    const mod = champ(H(12, "B"), "el:f1", "largeur", { mm: 914 });
    const reajout = ajout(H(15, "A"), "el:f1", { type: "FENETRE" });
    for (const ordre of permutations([ajoutF, ret, mod, reajout])) {
      const { etat } = appliquerTout(etatVide(), ordre);
      expect(estVivant(etat, "el:f1")).toBe(true);
      expect(valeurObjet(etat, "el:f1")).toEqual({ type: "FENETRE", largeur: { mm: 914 } });
    }
  });
  it("un ajout plus ancien que le retrait ne fait pas revivre", () => {
    const { etat } = appliquerTout(etatVide(), [retrait(H(10), "el:x"), ajout(H(4, "B"), "el:x", { type: "PORTE" })]);
    expect(estVivant(etat, "el:x")).toBe(false);
  });
  it("un objet d'avant le direct (jamais vu ajouté) est vivant, et un retrait le retire", () => {
    const e = etatVide();
    expect(estVivant(e, "mur:ancien")).toBe(true);
    const r = appliquer(e, retrait(H(3), "mur:ancien"));
    expect(r.effet).toEqual({ t: "retire", objet: "mur:ancien" });
  });
});

describe("idempotence, commutativité, associativité", () => {
  const ops: Operation[] = [
    ajout(H(1, "A"), "el:p1", { type: "PRISE", largeur: { mm: 70 } }),
    champ(H(2, "B"), "el:p1", "hauteurSol", { mm: 300 }),
    champ(H(3, "A"), "mur:m1", "longueur", { mm: 3000 }),
    champ(H(3, "B"), "mur:m1", "longueur", { mm: 3010 }),
    retrait(H(4, "B"), "el:p1"),
    champ(H(5, "A"), "el:p1", "largeur", { mm: 75 }),
    champ(H(6, "A"), "piece", "nom", "Salle de bain"),
  ];
  it("toutes les permutations donnent le même état", () => {
    const reference = vue(appliquerTout(etatVide(), ops.slice(0, 6)).etat);
    for (const p of permutations(ops.slice(0, 6))) expect(vue(appliquerTout(etatVide(), p).etat)).toEqual(reference);
  });
  it("une opération reçue deux fois = une fois (et le 2e passage n'a aucun effet)", () => {
    const une = appliquerTout(etatVide(), ops);
    const deux = appliquerTout(une.etat, ops);
    expect(vue(deux.etat)).toEqual(vue(une.etat));
    expect(deux.effets).toEqual([]);
  });
  it("fusion des états : commutative, associative, idempotente, égale à tout appliquer", () => {
    const a = appliquerTout(etatVide(), ops.slice(0, 3)).etat;
    const b = appliquerTout(etatVide(), ops.slice(3, 5)).etat;
    const c = appliquerTout(etatVide(), ops.slice(5)).etat;
    const tout = vue(appliquerTout(etatVide(), ops).etat);
    expect(vue(fusionnerEtats(a, b))).toEqual(vue(fusionnerEtats(b, a)));
    expect(vue(fusionnerEtats(fusionnerEtats(a, b), c))).toEqual(vue(fusionnerEtats(a, fusionnerEtats(b, c))));
    expect(vue(fusionnerEtats(a, a))).toEqual(vue(a));
    expect(vue(fusionnerEtats(fusionnerEtats(a, b), c))).toEqual(tout);
    expect(conflits(fusionnerEtats(c, fusionnerEtats(b, a)))).toEqual(conflits(appliquerTout(etatVide(), ops).etat));
  });
  it("fusion de deux suites : sans doublon, triée, commutative", () => {
    const s1 = [ops[0], ops[2], ops[4]];
    const s2 = [ops[4], ops[1], ops[3], ops[0]];
    const f = fusionnerSuites(s1, s2);
    expect(f.map((o) => o.id)).toEqual(fusionnerSuites(s2, s1).map((o) => o.id));
    expect(new Set(f.map((o) => o.id)).size).toBe(f.length);
    expect(f).toHaveLength(5);
    for (let i = 1; i < f.length; i++) expect(comparerHorloges(f[i - 1].h, f[i].h)).toBeLessThanOrEqual(0);
  });
});

describe("validation des opérations reçues", () => {
  const T = 1_800_000_000_000;
  it("accepte une opération correcte", () => {
    expect(validerOperation({ id: "abcdefgh-1", h: { t: T, n: 0, app: "ipad-1" }, type: "champ", objet: "mur:abc", champ: "longueur", valeur: { mm: 1 } }, T)).not.toBeNull();
  });
  it.each([
    [{ id: "x", h: { t: T, n: 0, app: "a" }, type: "champ", objet: "piece", champ: "nom", valeur: "" }], // id trop court
    [{ id: "abcdefgh", h: { t: T + 2 * 86_400_000, n: 0, app: "a" }, type: "champ", objet: "piece", champ: "nom", valeur: "" }], // futur
    [{ id: "abcdefgh", h: { t: T, n: 0, app: "a" }, type: "champ", objet: "autre:1", champ: "nom", valeur: "" }],
    [{ id: "abcdefgh", h: { t: T, n: 0, app: "a" }, type: "champ", objet: "piece", champ: "__proto__", valeur: "" }],
    [{ id: "abcdefgh", h: { t: T, n: 0, app: "a" }, type: "ajout", objet: "piece", valeur: {} }],
    [{ id: "abcdefgh", h: { t: T, n: 0, app: "a" }, type: "retrait", objet: "piece" }],
    [{ id: "abcdefgh", h: { t: T, n: 0, app: "a" }, type: "champ", objet: "piece", champ: "notes", valeur: "x".repeat(20_000) }],
    [{ id: "abcdefgh", h: { t: T, n: 0, app: "a" }, type: "effacerTout", objet: "piece" }],
    [null],
  ])("refuse %#", (x) => expect(validerOperation(x, T)).toBeNull());
});

// ── Saisie du croquis ↔ opérations ──────────────────────────────────────────────────────────────
const M = (mm: number | null) => (mm === null ? { mm: null, etat: "NON_MESUREE" as const } : { mm, etat: "CONFIRMEE" as const });
const mur = (ref: string, direction: MurSaisie["direction"], mm: number | null): MurSaisie => ({ ref, direction, longueur: M(mm) });
const base = (): FicheSaisie => ({
  type: "CUISINE", nom: "Cuisine", hauteurPlafond: M(null),
  murs: [mur("m1", "E", null), mur("m2", "S", null), mur("m3", "O", null), mur("m4", "N", null)],
  elements: [], controles: [],
});
const fenetre = (ref: string, murRef: string) => ({ ref, type: "FENETRE" as const, murRef, position: M(null), largeur: M(900), profondeur: M(null), hauteur: M(null), hauteurSol: M(null) });

/** Un appareil : sa saisie, son état du direct, son horloge. */
class Appareil {
  fiche: FicheSaisie;
  etat = etatVide();
  h: Horloge | null = null;
  envoyees: Operation[] = [];
  constructor(public app: string, fiche: FicheSaisie, private maintenant: () => number) { this.fiche = fiche; }
  modifier(f: (x: FicheSaisie) => FicheSaisie) {
    const apres = f(this.fiche);
    for (const c of diffSaisies(this.fiche, apres)) {
      this.h = tic(this.h, this.maintenant(), this.app);
      const op = { ...(c as Changement), id: `${this.app}-${this.envoyees.length}-${this.h.t}`, h: this.h } as Operation;
      this.etat = appliquer(this.etat, op).etat;
      this.envoyees.push(op);
    }
    this.fiche = apres;
  }
  recevoir(ops: Operation[]) {
    const effets = [];
    for (const op of ops) {
      this.h = recevoirHorloge(this.h, op.h, this.maintenant(), this.app);
      const r = appliquer(this.etat, op);
      this.etat = r.etat;
      effets.push(r.effet);
    }
    const ordre = this.etat.registres.piece?.ordreMurs?.v as string[] | undefined;
    this.fiche = appliquerEffets(this.fiche, effets, ordre);
  }
}
const tri = (f: FicheSaisie) => ({ ...f, elements: [...f.elements].sort((a, b) => a.ref.localeCompare(b.ref)), controles: [...(f.controles ?? [])].sort((a, b) => a.ref.localeCompare(b.ref)) });

describe("saisie : diff et application", () => {
  it("diff fin : un champ, un ajout, un retrait, l'ordre des murs", () => {
    const a = base();
    const b: FicheSaisie = { ...a, nom: "Cuisine 2", murs: [a.murs[1], a.murs[0], a.murs[2], { ...a.murs[3], longueur: M(2000) }], elements: [fenetre("f1", "m1")] };
    const d = diffSaisies(a, b);
    expect(d).toContainEqual({ type: "champ", objet: "piece", champ: "nom", valeur: "Cuisine 2" });
    expect(d).toContainEqual({ type: "champ", objet: "mur:m4", champ: "longueur", valeur: M(2000) });
    expect(d).toContainEqual({ type: "ajout", objet: "el:f1", valeur: { type: "FENETRE", murRef: "m1", position: M(null), largeur: M(900), profondeur: M(null), hauteur: M(null), hauteurSol: M(null) } });
    expect(d).toContainEqual({ type: "champ", objet: "piece", champ: "ordreMurs", valeur: ["m2", "m1", "m3", "m4"] });
    expect(diffSaisies(b, a)).toContainEqual({ type: "retrait", objet: "el:f1" });
    expect(diffSaisies(a, a)).toEqual([]);
  });
  it("champ facultatif retiré : ABSENT, puis la clé disparaît chez l'autre", () => {
    const a: FicheSaisie = { ...base(), plafond: { forme: "PENTE", bas: M(2000) } };
    const { plafond: _p, ...b } = a;
    void _p;
    const d = diffSaisies(a, b as FicheSaisie);
    expect(d).toEqual([{ type: "champ", objet: "piece", champ: "plafond", valeur: ABSENT }]);
    const f = appliquerEffets(a, [{ t: "champ", objet: "piece", champ: "plafond", valeur: ABSENT }]);
    expect("plafond" in f).toBe(false);
  });
  it("ordonnerMurs garde les murs inconnus de l'ordre à la fin", () => {
    const m = base().murs;
    expect(ordonnerMurs(m, ["m3", "m1"]).map((x) => x.ref)).toEqual(["m3", "m1", "m2", "m4"]);
  });
  it("renommerRefs suit les ids attribués par le serveur", () => {
    const c = renommerRefs([{ type: "ajout", objet: "el:f1", valeur: { murRef: "m1" } }, { type: "champ", objet: "piece", champ: "ordreMurs", valeur: ["m1", "m2"] }], { m1: "X", f1: "Y" });
    expect(c).toEqual([{ type: "ajout", objet: "el:Y", valeur: { murRef: "X" } }, { type: "champ", objet: "piece", champ: "ordreMurs", valeur: ["X", "m2"] }]);
  });
  it("élément d'un mur retiré par l'autre : détaché, jamais sur un mur fantôme", () => {
    const f = { ...base(), elements: [{ ...fenetre("f1", "m2"), position: M(300) }] };
    const g = appliquerEffets(f, [{ t: "retire", objet: "mur:m2" }]);
    expect(g.murs.map((m) => m.ref)).toEqual(["m1", "m3", "m4"]);
    expect(g.elements[0]).toMatchObject({ murRef: null, position: M(null) });
  });
});

describe("deux appareils sur le même relevé : ils convergent", () => {
  it("chacun mesure ses murs et pose ses éléments, échange dans le désordre : même saisie des deux côtés", () => {
    let t = 1000;
    const horloge = () => (t += 7);
    const A = new Appareil("A", base(), horloge);
    const B = new Appareil("B", base(), horloge);
    A.modifier((f) => ({ ...f, murs: f.murs.map((m) => (m.ref === "m1" ? { ...m, longueur: M(3000) } : m)) }));
    B.modifier((f) => ({ ...f, murs: f.murs.map((m) => (m.ref === "m2" ? { ...m, longueur: M(2500) } : m)) }));
    A.modifier((f) => ({ ...f, elements: [...f.elements, fenetre("fa", "m1")] }));
    B.modifier((f) => ({ ...f, elements: [...f.elements, fenetre("fb", "m3")], hauteurPlafond: M(2438) }));
    // Même mur, même champ : la dernière gagne (B, plus tard).
    A.modifier((f) => ({ ...f, murs: f.murs.map((m) => (m.ref === "m4" ? { ...m, longueur: M(1999) } : m)) }));
    B.modifier((f) => ({ ...f, murs: f.murs.map((m) => (m.ref === "m4" ? { ...m, longueur: M(2001) } : m)) }));
    A.recevoir([...B.envoyees].reverse());
    B.recevoir(A.envoyees);
    expect(tri(A.fiche)).toEqual(tri(B.fiche));
    expect(A.fiche.murs.map((m) => m.longueur.mm)).toEqual([3000, 2500, null, 2001]);
    expect(A.fiche.hauteurPlafond.mm).toBe(2438);
    expect(A.fiche.elements.map((e) => e.ref).sort()).toEqual(["fa", "fb"]);
  });
  it("A retire une fenêtre pendant que B la mesure : retirée des deux côtés, B prévenu", () => {
    let t = 1000;
    const horloge = () => (t += 5);
    const depart = { ...base(), elements: [fenetre("f1", "m1")] };
    const A = new Appareil("A", depart, horloge);
    const B = new Appareil("B", depart, horloge);
    A.modifier((f) => ({ ...f, elements: [] }));
    B.modifier((f) => ({ ...f, elements: f.elements.map((e) => ({ ...e, hauteur: M(1200) })) }));
    A.recevoir(B.envoyees);
    B.recevoir(A.envoyees);
    expect(A.fiche.elements).toEqual([]);
    expect(B.fiche.elements).toEqual([]);
    expect(conflits(B.etat).map((c) => c.champ)).toEqual(["hauteur"]);
  });
  it("un mur ajouté par A (changement de forme) arrive à sa place chez B", () => {
    let t = 1000;
    const horloge = () => (t += 5);
    const A = new Appareil("A", base(), horloge);
    const B = new Appareil("B", base(), horloge);
    A.modifier((f) => ({ ...f, murs: [f.murs[0], mur("m5", "S", null), ...f.murs.slice(1)] }));
    // L'ordre arrive AVANT l'ajout du mur (réseau) : le mur se place quand même au bon endroit.
    B.recevoir([...A.envoyees].sort((x) => (x.type === "champ" ? -1 : 1)));
    expect(B.fiche.murs.map((m) => m.ref)).toEqual(["m1", "m5", "m2", "m3", "m4"]);
  });
});
