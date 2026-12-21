import { describe, expect, it } from "vitest";
import {
  ajouter, echec, fileVide, oublierAbandon, phraseAttente, prets, recul, reporter, resume, reussi, transformer, vider,
  type Depot, type FileAttente, type OptionsFile, type ResultatEnvoi, type ElementFile,
} from "./file";

const O: OptionsFile = { plafond: 3, maxEssais: 3, maxAbandonnes: 2 };
type C = { v: number; mur?: string };

function depotMemoire<T>(depart: FileAttente<T> = fileVide<T>()) {
  let f = depart;
  let chaine = Promise.resolve();
  const depot: Depot<T> = {
    maj(fn) {
      const p = chaine.then(() => { f = fn(f); return f; });
      chaine = p.then(() => undefined);
      return p;
    },
  };
  return { depot, lire: () => f };
}

describe("ajout, ordre, dédoublonnage, plafond", () => {
  it("garde l'ordre d'ajout", () => {
    let f = fileVide<C>();
    for (const [i, c] of ["a", "b", "c"].entries()) f = ajouter(f, { cle: c, genre: "mesure", charge: { v: i } }, 10).file;
    expect(prets(f, 10).map((e) => e.cle)).toEqual(["a", "b", "c"]);
  });
  it("même clé : remplace la charge, garde la place, remet les essais à zéro", () => {
    let f = fileVide<C>();
    f = ajouter(f, { cle: "fiche:1", genre: "fiche", charge: { v: 1 } }, 0).file;
    f = ajouter(f, { cle: "m", genre: "mesure", charge: { v: 2 } }, 0).file;
    f = echec(f, "fiche:1", f.elements[0].jeton, "500", 0);
    const r = ajouter(f, { cle: "fiche:1", genre: "fiche", charge: { v: 3 } }, 5);
    expect(r.resultat).toBe("remplace");
    expect(r.file.elements.map((e) => [e.cle, e.charge.v, e.essais])).toEqual([["fiche:1", 3, 0], ["m", 2, 0]]);
    expect(prets(r.file, 5).map((e) => e.cle)).toEqual(["fiche:1", "m"]);
  });
  it("plafond : refuse le nouvel élément, ne jette rien, mais accepte un remplacement", () => {
    let f = fileVide<C>();
    for (const c of ["a", "b", "c"]) f = ajouter(f, { cle: c, genre: "mesure", charge: { v: 0 } }, 0, O).file;
    const r = ajouter(f, { cle: "d", genre: "mesure", charge: { v: 0 } }, 0, O);
    expect(r.resultat).toBe("pleine");
    expect(r.file.elements).toHaveLength(3);
    expect(ajouter(f, { cle: "a", genre: "mesure", charge: { v: 9 } }, 0, O).resultat).toBe("remplace");
  });
});

describe("réessais et abandon", () => {
  it("recul croissant puis plafonné", () => {
    expect([1, 2, 3, 4, 5, 6, 7, 20].map(recul)).toEqual([2000, 5000, 15000, 30000, 60000, 120000, 300000, 300000]);
  });
  it("un échec repousse l'élément ; il n'est plus « prêt » avant son heure", () => {
    let f = ajouter(fileVide<C>(), { cle: "a", genre: "photo", charge: { v: 0 } }, 0).file;
    f = echec(f, "a", f.elements[0].jeton, "503", 1000);
    expect(prets(f, 1000)).toEqual([]);
    expect(prets(f, 3000).map((e) => e.cle)).toEqual(["a"]);
    expect(f.elements[0].derniereErreur).toBe("503");
  });
  it("trop d'échecs → abandon signalé ; refus définitif → abandon immédiat ; liste bornée", () => {
    let f = ajouter(fileVide<C>(), { cle: "a", genre: "photo", charge: { v: 0 } }, 0, O).file;
    for (let i = 0; i < 3; i++) f = echec(f, "a", f.elements[0]?.jeton ?? -1, "x", i, false, O);
    expect(f.elements).toEqual([]);
    expect(f.abandonnes.map((e) => e.cle)).toEqual(["a"]);
    for (const c of ["b", "c"]) {
      f = ajouter(f, { cle: c, genre: "photo", charge: { v: 0 } }, 0, O).file;
      f = echec(f, c, f.elements[0].jeton, "refusée", 0, true, O);
    }
    expect(f.abandonnes.map((e) => e.cle)).toEqual(["b", "c"]);
    expect(oublierAbandon(f, "b").abandonnes.map((e) => e.cle)).toEqual(["c"]);
    expect(resume(f).abandonnes).toBe(2);
  });
  it("renvoyer une clé abandonnée la remet en file", () => {
    let f = ajouter(fileVide<C>(), { cle: "a", genre: "photo", charge: { v: 0 } }, 0).file;
    f = echec(f, "a", f.elements[0].jeton, "x", 0, true);
    f = ajouter(f, { cle: "a", genre: "photo", charge: { v: 1 } }, 1).file;
    expect(f.abandonnes).toEqual([]);
    expect(f.elements).toHaveLength(1);
  });
  it("reporter ne compte pas d'essai", () => {
    let f = ajouter(fileVide<C>(), { cle: "a", genre: "photo", charge: { v: 0 } }, 0).file;
    f = reporter(f, "a", f.elements[0].jeton, 0, 5000);
    expect(f.elements[0].essais).toBe(0);
    expect(prets(f, 4999)).toEqual([]);
  });
});

describe("jeton : jamais de perte d'une version plus récente", () => {
  it("le « réussi » d'une ancienne version ne retire pas la nouvelle", () => {
    let f = ajouter(fileVide<C>(), { cle: "fiche:1", genre: "fiche", charge: { v: 1 } }, 0).file;
    const vieux = f.elements[0].jeton;
    f = ajouter(f, { cle: "fiche:1", genre: "fiche", charge: { v: 2 } }, 1).file;
    f = reussi(f, "fiche:1", vieux);
    expect(f.elements.map((e) => e.charge.v)).toEqual([2]);
    f = reussi(f, "fiche:1", f.elements[0].jeton);
    expect(f.elements).toEqual([]);
  });
});

describe("vider", () => {
  const prep = (cles: string[]) => {
    let f = fileVide<C>();
    for (const [i, c] of cles.entries()) f = ajouter(f, { cle: c, genre: c.split(":")[0], charge: { v: i } }, 0).file;
    return depotMemoire(f);
  };
  it("envoie dans l'ordre, un à la fois", async () => {
    const { depot, lire } = prep(["mesure:1", "mesure:2", "photo:1"]);
    const vus: string[] = [];
    const r = await vider(depot, async (e) => { vus.push(e.cle); return "ok"; }, () => 10);
    expect(vus).toEqual(["mesure:1", "mesure:2", "photo:1"]);
    expect(r).toMatchObject({ envoyes: 3, horsLigne: false });
    expect(lire().elements).toEqual([]);
  });
  it("s'arrête au premier « hors ligne » sans compter d'échec ; une exception = hors ligne", async () => {
    const { depot, lire } = prep(["a:1", "a:2"]);
    const vus: string[] = [];
    const r = await vider(depot, async (e) => { vus.push(e.cle); throw new Error("réseau"); }, () => 10);
    expect(vus).toEqual(["a:1"]);
    expect(r.horsLigne).toBe(true);
    expect(lire().elements.map((e) => e.essais)).toEqual([0, 0]);
  });
  it("« attendre » saute l'élément sans échec et passe au suivant", async () => {
    const { depot, lire } = prep(["photo:1", "mesure:1"]);
    const r = await vider(depot, async (e): Promise<ResultatEnvoi> => (e.cle === "photo:1" ? "attendre" : "ok"), () => 10);
    expect(r).toMatchObject({ envoyes: 1, reportes: 1 });
    expect(lire().elements.map((e) => [e.cle, e.essais])).toEqual([["photo:1", 0]]);
  });
  it("erreur : un seul essai par passage, puis abandon signalé si définitif", async () => {
    const { depot, lire } = prep(["photo:1", "photo:2"]);
    const r = await vider(depot, async (e): Promise<ResultatEnvoi> => (e.cle === "photo:1" ? { erreur: "trop lourde", definitif: true } : { erreur: "503" }), () => 10);
    expect(r).toMatchObject({ echecs: 2, abandons: ["photo:1"] });
    expect(lire().elements.map((e) => [e.cle, e.essais])).toEqual([["photo:2", 1]]);
    expect(lire().abandonnes.map((e) => e.cle)).toEqual(["photo:1"]);
  });
  it("élément remplacé PENDANT son envoi : la nouvelle version reste et part au passage suivant", async () => {
    const { depot, lire } = prep(["fiche:1"]);
    let premier = true;
    const envoyees: number[] = [];
    const executer = async (e: ElementFile<C>): Promise<ResultatEnvoi> => {
      envoyees.push(e.charge.v);
      if (premier) { premier = false; await depot.maj((f) => ajouter(f, { cle: "fiche:1", genre: "fiche", charge: { v: 99 } }, 5).file); }
      return "ok";
    };
    await vider(depot, executer, () => 10);
    expect(envoyees).toEqual([0, 99]);
    expect(lire().elements).toEqual([]);
  });
});

describe("divers", () => {
  it("transformer : les photos d'un mur renommé suivent", () => {
    let f = ajouter(fileVide<C>(), { cle: "p", genre: "photo", charge: { v: 0, mur: "tmp" } }, 0).file;
    f = transformer(f, (e) => (e.charge.mur === "tmp" ? { ...e.charge, mur: "vrai" } : null));
    expect(f.elements[0].charge.mur).toBe("vrai");
  });
  it("phrase du bandeau", () => {
    expect(phraseAttente({ mesure: 4, photo: 2 })).toBe("4 mesures et 2 photos");
    expect(phraseAttente({ photo: 1 })).toBe("1 photo");
    expect(phraseAttente({ fiche: 1, mesure: 1, note: 3 })).toBe("1 mesure, 3 notes et la fiche à enregistrer");
    expect(phraseAttente({})).toBe("");
  });
  it("résumé", () => {
    let f = fileVide<C>();
    f = ajouter(f, { cle: "a", genre: "mesure", charge: { v: 0 } }, 7).file;
    f = ajouter(f, { cle: "b", genre: "photo", charge: { v: 0 } }, 3).file;
    expect(resume(f)).toEqual({ total: 2, parGenre: { mesure: 1, photo: 1 }, abandonnes: 0, prochainEssai: 3 });
  });
});
