import { describe, expect, it, vi } from "vitest";
import {
  ATTENTE_MAX_MS,
  deciderGeste,
  envoyerGestePointage,
  estAConfirmer,
  etatAffiche,
  heureDuGeste,
  MESSAGE_AUCUN_ACTIF,
  MESSAGE_DEJA_POINTE,
  messageOubli,
  MESSAGE_POUR_SOI,
  noteAConfirmer,
  resultatDuGeste,
  validerGeste,
  type EtatEmploye,
  type GestePointage,
} from "./gestes";

const H = 3_600_000;
const recu = new Date("2026-12-16T15:00:00Z"); // 10 h 00 à Québec
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const geste = (x: Partial<GestePointage>): GestePointage => ({ idClient: id(1), type: "ENTREE", faitLe: recu.toISOString(), ...x });
const sansQuart: EtatEmploye = { ouverte: null, derniereSortie: null };

describe("heureDuGeste (correction de l'horloge du téléphone)", () => {
  it("téléphone en retard d'une heure : l'heure retenue est celle du toucher, corrigée", () => {
    // Toucher à 7 h 02 réelles ; le téléphone affichait 6 h 02 ; envoi à 7 h 40 réelles (6 h 40 au téléphone).
    const recuLe = new Date("2026-12-16T12:40:00Z");
    const t = heureDuGeste(new Date("2026-12-16T11:02:00Z"), new Date("2026-12-16T11:40:00Z"), recuLe);
    expect(t.heure.toISOString()).toBe("2026-12-16T12:02:00.000Z");
    expect(t.appareil.toISOString()).toBe("2026-12-16T11:02:00.000Z");
    expect(t.horsLigne).toBe(true);
    expect(t.futur).toBe(false);
  });
  it("envoi immédiat : pas hors ligne ; jamais après la réception ; futur signalé", () => {
    expect(heureDuGeste(new Date(recu.getTime() - 1000), null, recu).horsLigne).toBe(false);
    const f = heureDuGeste(new Date(recu.getTime() + 3 * H), null, recu);
    expect(f.futur).toBe(true);
    expect(f.heure.getTime()).toBe(recu.getTime());
  });
});

describe("deciderGeste (machine d'états)", () => {
  it("entrée : créée à l'heure du toucher ; sur un quart ouvert = refus « déjà poinçonné »", () => {
    const t = heureDuGeste(new Date(recu.getTime() - 38 * 60_000), null, recu);
    expect(deciderGeste(sansQuart, geste({}), t)).toMatchObject({ faire: "creerEntree", heure: t.heure, raisons: [] });
    const ouvert: EtatEmploye = { ouverte: { id: "e1", clockIn: new Date(recu.getTime() - H), idClient: null, pauseOuverte: null }, derniereSortie: null };
    expect(deciderGeste(ouvert, geste({}), t)).toEqual({ faire: "refus", raison: MESSAGE_DEJA_POINTE });
    const oublie: EtatEmploye = { ouverte: { id: "e1", clockIn: new Date(recu.getTime() - 20 * H), idClient: null, pauseOuverte: null }, derniereSortie: null };
    const r = deciderGeste(oublie, geste({}), t);
    expect(r.faire === "refus" && r.raison).toMatch(/^Pointage oublié/);
  });

  it("geste de 3 jours = à confirmer (jamais accepté tel quel)", () => {
    const t = heureDuGeste(new Date(recu.getTime() - 72 * H), null, recu);
    const d = deciderGeste(sansQuart, geste({}), t);
    expect(d.faire).toBe("creerEntree");
    expect(d.faire === "creerEntree" && d.raisons.join()).toMatch(/reçu 72 h après/);
  });

  it("entrée avant la sortie précédente : ramenée à la sortie, à confirmer", () => {
    const sortie = new Date(recu.getTime() - H);
    const t = heureDuGeste(new Date(recu.getTime() - 2 * H), null, recu);
    const d = deciderGeste({ ouverte: null, derniereSortie: sortie }, geste({}), t);
    expect(d).toMatchObject({ faire: "creerEntree", heure: sortie });
    expect(d.faire === "creerEntree" && d.raisons[0]).toMatch(/avant la sortie précédente/);
  });

  it("sortie : avant l'entrée = 0 h et à confirmer ; quart de plus de 16 h = refus « pointage oublié » (Q-2)", () => {
    const clockIn = new Date(recu.getTime() - H);
    const ouvert: EtatEmploye = { ouverte: { id: "e1", clockIn, idClient: null, pauseOuverte: null }, derniereSortie: null };
    const avant = deciderGeste(ouvert, geste({ type: "SORTIE" }), heureDuGeste(new Date(recu.getTime() - 2 * H), null, recu));
    expect(avant).toMatchObject({ faire: "fermerEntree", entreeId: "e1", heure: clockIn });
    expect(avant.faire === "fermerEntree" && avant.raisons[0]).toMatch(/avant l'entrée/);
    const long: EtatEmploye = { ouverte: { id: "e1", clockIn: new Date(recu.getTime() - 17 * H), idClient: null, pauseOuverte: null }, derniereSortie: null };
    const d = deciderGeste(long, geste({ type: "SORTIE" }), heureDuGeste(recu, null, recu));
    expect(d).toEqual({ faire: "refus", raison: messageOubli(long.ouverte!.clockIn) });
  });

  it("entrée puis sortie dans le désordre : la sortie attend son entrée, puis passe au 2e vidage", () => {
    const t = heureDuGeste(new Date(recu.getTime() - 10 * 60_000), null, recu);
    const sortie = geste({ idClient: id(2), type: "SORTIE", entreeIdClient: id(1) });
    expect(deciderGeste({ ...sansQuart, entreeVisee: "inconnue" }, sortie, t)).toMatchObject({ faire: "attendre" });
    const ouvert: EtatEmploye = { ouverte: { id: "e1", clockIn: new Date(recu.getTime() - H), idClient: id(1), pauseOuverte: null }, derniereSortie: null };
    expect(deciderGeste(ouvert, sortie, t)).toMatchObject({ faire: "fermerEntree", entreeId: "e1" });
  });

  it("sortie qui attend trop longtemps son entrée = refus ; entrée connue mais fermée = refus ; sans entrée = refus", () => {
    const vieux = heureDuGeste(new Date(recu.getTime() - ATTENTE_MAX_MS - H), null, recu);
    const sortie = geste({ idClient: id(2), type: "SORTIE", entreeIdClient: id(1) });
    expect(deciderGeste({ ...sansQuart, entreeVisee: "inconnue" }, sortie, vieux).faire).toBe("refus");
    const t = heureDuGeste(recu, null, recu);
    expect(deciderGeste({ ...sansQuart, entreeVisee: "connue" }, sortie, t).faire).toBe("refus");
    expect(deciderGeste(sansQuart, geste({ type: "SORTIE" }), t)).toEqual({ faire: "refus", raison: MESSAGE_AUCUN_ACTIF });
  });

  it("pause et reprise : pause déjà en cours refusée ; reprise sans pause = rien (renvoi) ; reprise qui attend sa pause", () => {
    const t = heureDuGeste(recu, null, recu);
    const clockIn = new Date(recu.getTime() - H);
    const enPause: EtatEmploye = { ouverte: { id: "e1", clockIn, idClient: null, pauseOuverte: { id: "p1", debut: new Date(recu.getTime() - 10 * 60_000) } }, derniereSortie: null };
    expect(deciderGeste(enPause, geste({ type: "PAUSE" }), t)).toMatchObject({ faire: "refus" });
    expect(deciderGeste(enPause, geste({ type: "REPRISE" }), t)).toMatchObject({ faire: "fermerPause", pauseId: "p1", entreeId: "e1" });
    const auTravail: EtatEmploye = { ouverte: { id: "e1", clockIn, idClient: null, pauseOuverte: null }, derniereSortie: null };
    expect(deciderGeste(auTravail, geste({ type: "PAUSE" }), t)).toMatchObject({ faire: "ouvrirPause", entreeId: "e1" });
    expect(deciderGeste(auTravail, geste({ type: "REPRISE" }), t)).toEqual({ faire: "rien", entreeId: "e1" });
    expect(deciderGeste({ ...auTravail, pauseVisee: "inconnue" }, geste({ type: "REPRISE", pauseIdClient: id(9) }), t).faire).toBe("attendre");
    expect(deciderGeste({ ...auTravail, pauseVisee: { id: "p1", entreeId: "e1", debut: clockIn, ouverte: false } }, geste({ type: "REPRISE", pauseIdClient: id(9) }), t)).toEqual({ faire: "rien", entreeId: "e1" });
  });
});

describe("validerGeste", () => {
  it("un employé ne pointe que pour lui-même", () => {
    expect(validerGeste({ ...geste({}), resourceId: "autre" })).toMatchObject({ ok: false, raison: MESSAGE_POUR_SOI });
  });
  it("refuse type, heure, idClient, position ou photo invalides ; garde le reste", () => {
    expect(validerGeste({ idClient: "x" }).ok).toBe(false);
    expect(validerGeste({ ...geste({}), type: "DANSE" }).ok).toBe(false);
    expect(validerGeste({ ...geste({}), faitLe: "hier" }).ok).toBe(false);
    expect(validerGeste({ ...geste({}), lat: 200, lng: 0 }).ok).toBe(false);
    expect(validerGeste({ ...geste({}), photo: "../secret" }).ok).toBe(false);
    const v = validerGeste({ ...geste({ projectId: "p1", taskId: "t1", lat: 46.8, lng: -71.2, photo: "punch-abc.jpg" }) });
    expect(v).toMatchObject({ ok: true, geste: { projectId: "p1", taskId: "t1", lat: 46.8, lng: -71.2, photo: "punch-abc.jpg" } });
  });
});

describe("note « à confirmer »", () => {
  it("ajoutée à la note existante, heure du téléphone en heure de Québec", () => {
    const n = noteAConfirmer("Oubli", "ENTREE", ["reçu 72 h après le pointage"], new Date("2026-12-16T12:02:00Z"));
    expect(n).toBe("Oubli | Hors ligne, à confirmer (entrée) : reçu 72 h après le pointage ; heure du téléphone 16 déc. 7 h 02.");
    expect(estAConfirmer(n)).toBe(true);
    expect(noteAConfirmer(null, "SORTIE", [], new Date())).toBeNull();
  });
});

describe("côté téléphone", () => {
  it("résultat d'un geste → résultat de la file", () => {
    expect(resultatDuGeste({ idClient: id(1), ok: true, deja: true, entreeId: "e1", heure: null, horsLigne: false, aConfirmer: false })).toBe("ok");
    expect(resultatDuGeste({ idClient: id(1), ok: false, raison: "x", attendre: true })).toBe("attendre");
    expect(resultatDuGeste({ idClient: id(1), ok: false, raison: MESSAGE_DEJA_POINTE })).toEqual({ erreur: MESSAGE_DEJA_POINTE, definitif: true });
    expect(resultatDuGeste(null)).toEqual({ erreur: "Réponse du serveur illisible." });
  });

  it("envoi : idClient = clé, heure d'envoi ajoutée ; réseau coupé = hors ligne ; 401 = hors ligne", async () => {
    const e = { cle: id(1), genre: "pointage", charge: { type: "ENTREE", faitLe: "2026-12-16T12:02:00.000Z" }, jeton: 1, ajouteLe: 0, essais: 0, prochainEssai: 0 };
    const f = vi.fn(async () => new Response(JSON.stringify({ resultats: [{ idClient: id(1), ok: true, deja: false }] }), { status: 200 }));
    expect(await envoyerGestePointage(e, f as unknown as typeof fetch, () => new Date("2026-12-16T12:40:00Z"))).toBe("ok");
    const corps = JSON.parse((f.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(corps.gestes[0]).toMatchObject({ idClient: id(1), type: "ENTREE", envoyeLe: "2026-12-16T12:40:00.000Z" });
    expect(await envoyerGestePointage(e, (async () => { throw new TypeError("réseau"); }) as unknown as typeof fetch)).toBe("hors_ligne");
    expect(await envoyerGestePointage(e, (async () => new Response("{}", { status: 401 })) as unknown as typeof fetch)).toBe("hors_ligne");
  });

  it("état affiché : entrée gardée = en poste (en attente) ; puis pause ; puis sortie", () => {
    const entree = { idClient: id(1), type: "ENTREE" as const, faitLe: "2026-12-16T12:02:00.000Z", projectName: "Chantier A" };
    expect(etatAffiche(null, [entree]).actif).toMatchObject({ clockIn: entree.faitLe, enAttente: true, entreeIdClient: id(1), onBreak: false });
    const pause = { idClient: id(2), type: "PAUSE" as const, faitLe: "2026-12-16T15:00:00.000Z", projectName: null };
    expect(etatAffiche(null, [entree, pause]).actif).toMatchObject({ onBreak: true, pauseIdClient: id(2) });
    const sortie = { idClient: id(3), type: "SORTIE" as const, faitLe: "2026-12-16T21:00:00.000Z", projectName: null };
    expect(etatAffiche(null, [entree, sortie])).toEqual({ actif: null, sortieEnAttente: sortie.faitLe });
    expect(etatAffiche({ clockIn: "x", projectName: null, onBreak: false }, []).actif).toMatchObject({ enAttente: false, entreeIdClient: null });
  });
});
