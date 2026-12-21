import { describe, expect, it } from "vitest";
import { ajouter, fileVide, phraseAttente, vider, type Depot, type ElementFile, type FileAttente } from "./file";
import { ERREUR_GENRE_INCONNU, ID_CLIENT_RE, executeurDuRegistre, nouvelIdClient, phraseBandeau, resultatDeReponse, type Registre } from "./terrain";

function depotMemoire(depart: FileAttente<unknown> = fileVide<unknown>()) {
  let f = depart;
  let chaine = Promise.resolve();
  const depot: Depot<unknown> = {
    maj(fn) {
      const p = chaine.then(() => { f = fn(f); return f; });
      chaine = p.then(() => undefined);
      return p;
    },
  };
  return { depot, lire: () => f };
}

const avec = (...x: [string, string][]) => x.reduce((f, [cle, genre]) => ajouter<unknown>(f, { cle, genre, charge: { cle } }, 0).file, fileVide<unknown>());

describe("phraseAttente : genres du terrain", () => {
  it("nomme les nouveaux genres, après ceux du relevé", () => {
    expect(phraseAttente({ photo: 2, pointage: 1 })).toBe("2 photos et 1 pointage");
    expect(phraseAttente({ imprevu: 1, deficience: 2, rapport: 1 })).toBe("1 rapport, 1 imprévu et 2 déficiences");
    expect(phraseAttente({ billet: 3, inspection: 1 })).toBe("1 inspection et 3 billets");
  });
  it("la phrase du relevé ne change pas", () => {
    expect(phraseAttente({ mesure: 4, photo: 2 })).toBe("4 mesures et 2 photos");
    expect(phraseAttente({ fiche: 1, mesure: 1, note: 3 })).toBe("1 mesure, 3 notes et la fiche à enregistrer");
  });
  it("bandeau : « … en attente d'envoi », rien si vide", () => {
    expect(phraseBandeau("2 photos et 1 pointage", 3)).toBe("2 photos et 1 pointage en attente d'envoi");
    expect(phraseBandeau("", 1)).toBe("1 envoi en attente d'envoi");
    expect(phraseBandeau("", 0)).toBe("");
  });
});

describe("idClient", () => {
  it("créé sur l'appareil, au format accepté par le serveur, jamais deux fois le même", () => {
    const a = nouvelIdClient();
    expect(ID_CLIENT_RE.test(a)).toBe(true);
    expect(nouvelIdClient()).not.toBe(a);
  });
  it("repli sans crypto.randomUUID (vieux Safari)", () => {
    const sansUuid = { getRandomValues: <T extends ArrayBufferView | null>(o: T): T => { (o as unknown as Uint8Array).fill(171); return o; } };
    expect(nouvelIdClient(sansUuid)).toBe("abababab-abab-abab-abab-abababababab");
    expect(ID_CLIENT_RE.test(nouvelIdClient(undefined))).toBe(true);
  });
});

describe("registre des exécuteurs", () => {
  it("genre inconnu = abandon signalé, gardé dans la liste (jamais perdu)", async () => {
    const { depot, lire } = depotMemoire(avec(["a", "rapport"]));
    const r = await vider(depot, executeurDuRegistre({}), () => 0);
    expect(r.abandons).toEqual(["a"]);
    expect(lire().elements).toEqual([]);
    expect(lire().abandonnes.map((e) => [e.cle, e.genre, e.derniereErreur])).toEqual([["a", "rapport", ERREUR_GENRE_INCONNU]]);
    expect((lire().abandonnes[0].charge as { cle: string }).cle).toBe("a");
  });
  it("chaque genre part par son exécuteur, dans l'ordre", async () => {
    const vus: string[] = [];
    const registre: Registre = {
      pointage: async (e: ElementFile<unknown>) => { vus.push(`p:${e.cle}`); return "ok"; },
      photo: async (e: ElementFile<unknown>) => { vus.push(`f:${e.cle}`); return "ok"; },
    };
    const { depot, lire } = depotMemoire(avec(["1", "pointage"], ["2", "photo"], ["3", "pointage"]));
    const r = await vider(depot, executeurDuRegistre(registre), () => 0);
    expect(vus).toEqual(["p:1", "f:2", "p:3"]);
    expect(r.envoyes).toBe(3);
    expect(lire().elements).toEqual([]);
  });
  it("« hors_ligne » arrête le vidage : les suivants restent en file, sans échec compté", async () => {
    const appels: string[] = [];
    const registre: Registre = { pointage: async (e) => { appels.push(e.cle); return "hors_ligne"; } };
    const { depot, lire } = depotMemoire(avec(["1", "pointage"], ["2", "pointage"]));
    const r = await vider(depot, executeurDuRegistre(registre), () => 0);
    expect(r.horsLigne).toBe(true);
    expect(appels).toEqual(["1"]);
    expect(lire().elements.map((e) => [e.cle, e.essais])).toEqual([["1", 0], ["2", 0]]);
  });
  it("un genre qui s'appelle comme une propriété d'objet n'est pas pris pour un exécuteur", async () => {
    const { depot, lire } = depotMemoire(avec(["a", "toString"]));
    await vider(depot, executeurDuRegistre({}), () => 0);
    expect(lire().abandonnes.map((e) => e.cle)).toEqual(["a"]);
  });
});

describe("réponse d'une route API → résultat de la file", () => {
  it("2xx envoyé ; pas de réponse ou session échue = hors ligne", () => {
    expect(resultatDeReponse(200)).toBe("ok");
    expect(resultatDeReponse(201)).toBe("ok");
    expect(resultatDeReponse(null)).toBe("hors_ligne");
    expect(resultatDeReponse(401)).toBe("hors_ligne");
  });
  it("serveur indisponible : réessayé ; refus : abandon immédiat avec le message du serveur", () => {
    expect(resultatDeReponse(503)).toEqual({ erreur: "Erreur du serveur (503)" });
    expect(resultatDeReponse(429, "Trop de demandes")).toEqual({ erreur: "Trop de demandes" });
    expect(resultatDeReponse(408)).toEqual({ erreur: "Erreur du serveur (408)" });
    expect(resultatDeReponse(400, "Projet inconnu")).toEqual({ erreur: "Projet inconnu", definitif: true });
    expect(resultatDeReponse(403)).toEqual({ erreur: "Erreur du serveur (403)", definitif: true });
  });
});
