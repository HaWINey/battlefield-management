/** Plan 18 (T2.10, T4.3) — file d'envoi hors ligne : idempotence, retrait après accusé seulement, refus gardés. */
import { describe, expect, it } from "vitest";
import type { EntreeCognage } from "@/lib/pap/cognage";
import { FileEnvoi, magasinMemoire, nouvelIdClient, type Envoyeur } from "./file-envoi";

const entree = (idClient: string, faitLe = "2026-11-21T15:00:00.000Z"): EntreeCognage => ({ idClient, porteId: "p1", statutCode: "PAS_LA", faitLe });
const horloge = () => new Date("2026-11-21T15:05:00.000Z");

/** Serveur simulé, idempotent par idClient comme lib/pap/cognage.ts. */
function serveur(refuser: (e: EntreeCognage) => string | null = () => null) {
  const recus = new Map<string, EntreeCognage>();
  const appels: EntreeCognage[][] = [];
  const envoyer: Envoyeur = async (lot) => {
    appels.push(lot);
    const acceptes: string[] = [];
    const refuses: { idClient: string; raison: string }[] = [];
    for (const e of lot) {
      const r = refuser(e);
      if (r) refuses.push({ idClient: e.idClient, raison: r });
      else { recus.set(e.idClient, e); acceptes.push(e.idClient); }
    }
    return { acceptes, refuses };
  };
  return { envoyer, recus, appels };
}

describe("FileEnvoi", () => {
  it("n'ajoute pas deux fois le même idClient", async () => {
    const m = magasinMemoire();
    const f = new FileEnvoi(m, serveur().envoyer, horloge);
    await f.ajouter(entree("aaaaaaaa-1"));
    await f.ajouter(entree("aaaaaaaa-1"));
    expect(m.contenu()).toHaveLength(1);
  });

  it("retire seulement après accusé et envoie l'heure du téléphone (envoyeLe)", async () => {
    const m = magasinMemoire();
    const s = serveur();
    const f = new FileEnvoi(m, s.envoyer, horloge);
    await f.ajouter(entree("aaaaaaaa-1"));
    await f.ajouter(entree("aaaaaaaa-2"));
    const r = await f.vider();
    expect(r?.acceptes.sort()).toEqual(["aaaaaaaa-1", "aaaaaaaa-2"]);
    expect(m.contenu()).toHaveLength(0);
    expect(s.appels[0][0].envoyeLe).toBe("2026-11-21T15:05:00.000Z");
  });

  it("garde tout si le réseau échoue (aucune perte)", async () => {
    const m = magasinMemoire();
    const f = new FileEnvoi(m, async () => { throw new Error("Failed to fetch"); }, horloge);
    await f.ajouter(entree("aaaaaaaa-1"));
    expect(await f.vider()).toBeNull();
    expect(m.contenu()).toHaveLength(1);
    expect(m.contenu()[0].essais).toBe(1);
    expect((await f.etat()).dernierEchec).toMatch(/fetch/);
  });

  it("garde un élément sans accusé (réponse partielle) et le renvoie plus tard sans doublon", async () => {
    const m = magasinMemoire();
    let perdre = true;
    const s = serveur();
    const envoyer: Envoyeur = async (lot) => {
      const r = await s.envoyer(lot);
      if (perdre) { perdre = false; return { acceptes: r.acceptes.slice(0, 1), refuses: [] }; } // accusé perdu
      return r;
    };
    const f = new FileEnvoi(m, envoyer, horloge);
    await f.ajouter(entree("aaaaaaaa-1"));
    await f.ajouter(entree("aaaaaaaa-2"));
    await f.vider();
    expect(m.contenu().map((e) => e.idClient)).toEqual(["aaaaaaaa-2"]);
    await f.vider();
    expect(m.contenu()).toHaveLength(0);
    expect(s.recus.size).toBe(2); // le serveur idempotent n'a que 2 cognages
  });

  it("montre les refus avec la raison, ne les renvoie plus, puis les écarte ou les réessaie", async () => {
    const m = magasinMemoire();
    let refuser = true;
    const s = serveur((e) => (refuser && e.idClient === "aaaaaaaa-2" ? "Ville à vérifier" : null));
    const f = new FileEnvoi(m, s.envoyer, horloge);
    await f.ajouter(entree("aaaaaaaa-1"));
    await f.ajouter(entree("aaaaaaaa-2"));
    await f.ajouter(entree("aaaaaaaa-3"));
    await f.vider();
    const e = await f.etat();
    expect(e.enAttente).toBe(0);
    expect(e.refuses).toEqual([expect.objectContaining({ idClient: "aaaaaaaa-2", raison: "Ville à vérifier" })]);
    await f.vider();
    expect(s.appels).toHaveLength(1); // le refusé ne repart pas tout seul
    refuser = false;
    await f.reessayer("aaaaaaaa-2");
    await f.vider();
    expect(m.contenu()).toHaveLength(0);
    await f.ajouter(entree("aaaaaaaa-4"));
    await f.ecarter("aaaaaaaa-4"); // pas refusé : n'est pas écarté
    expect(m.contenu()).toHaveLength(1);
  });

  it("un seul vidage à la fois", async () => {
    const m = magasinMemoire();
    const s = serveur();
    const f = new FileEnvoi(m, s.envoyer, horloge);
    await f.ajouter(entree("aaaaaaaa-1"));
    await Promise.all([f.vider(), f.vider(), f.vider()]);
    expect(s.appels).toHaveLength(1);
  });

  it("envoie par lots de 50 au plus", async () => {
    const m = magasinMemoire();
    const s = serveur();
    const f = new FileEnvoi(m, s.envoyer, horloge);
    for (let i = 0; i < 120; i++) await f.ajouter(entree(`aaaaaaaa-${i}`));
    await f.vider();
    expect(s.appels.map((a) => a.length)).toEqual([50, 50, 20]);
    expect(m.contenu()).toHaveLength(0);
  });

  it("nouvelIdClient donne un UUID valide pour le serveur", () => {
    expect(nouvelIdClient()).toMatch(/^[0-9a-zA-Z-]{8,64}$/);
    expect(nouvelIdClient()).not.toBe(nouvelIdClient());
  });
});
