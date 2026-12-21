import { describe, expect, it } from "vitest";
import { calculerBlocs, creneauTient, CONFIG_DEFAUT, minutesVolOiseau, type Occupation, type Trajeteur } from "./calcul";

const BUREAU = { lat: 46.7766, lng: -71.286 }; // Sainte-Foy
const LEVIS = { lat: 46.8, lng: -71.18 };
const CHARLESBOURG = { lat: 46.86, lng: -71.27 };
const config = { ...CONFIG_DEFAUT, bureau: BUREAU, adresseBureau: "Sainte-Foy", margeMin: 10, tamponMin: 30 };

/** Trajeteur de test : 20 min partout, 0 sur place. */
const vingt: Trajeteur = async (a, b) => (a.lat === b.lat && a.lng === b.lng ? 0 : 20);

// Mardi 24 novembre 2026, heure de Québec = UTC-5
const h = (hh: number, mm = 0) => new Date(Date.UTC(2026, 10, 24, hh + 5, mm));
const occ = (id: string, debut: Date, dureeMin: number, o: Partial<Occupation> = {}): Occupation => ({
  id, personneId: "admin", debut, fin: new Date(debut.getTime() + dureeMin * 60_000), lieu: LEVIS, enPersonne: true, libelle: id, ...o,
});

describe("blocs de déplacement", () => {
  it("1re visite de la journée : depuis le bureau, route + marge", async () => {
    const [b] = await calculerBlocs([occ("a", h(10), 60)], config, vingt);
    expect(b.depuis).toEqual({ type: "bureau" });
    expect(b.minutes).toBe(30);
    expect(b.debut.toISOString()).toBe(h(9, 30).toISOString());
    expect(b.manqueMin).toBe(0);
  });

  it("visite suivante de la même personne : depuis la visite précédente, manque signalé", async () => {
    const blocs = await calculerBlocs([occ("a", h(10), 60), occ("b", h(11, 15), 60, { lieu: CHARLESBOURG })], config, vingt);
    const b = blocs.find((x) => x.occupationId === "b")!;
    expect(b.depuis).toEqual({ type: "rdv", id: "a", libelle: "a" });
    expect(b.manqueMin).toBe(15); // il faut 30 min, il n'y en a que 15
  });

  it("une autre personne ne compte pas comme point de départ", async () => {
    const blocs = await calculerBlocs([occ("a", h(10), 60), occ("b", h(11, 15), 60, { personneId: "assistant" })], config, vingt);
    expect(blocs.find((x) => x.occupationId === "b")!.depuis).toEqual({ type: "bureau" });
  });

  it("les appels n'ont pas de bloc ; retour au bureau en option", async () => {
    const blocs = await calculerBlocs([occ("appel", h(9), 15, { enPersonne: false, lieu: null }), occ("a", h(14), 60)], { ...config, retourBureau: true }, vingt);
    expect(blocs.map((b) => b.id)).toEqual(["trajet-a", "retour-a"]);
  });

  it("adresse inconnue : temps par défaut", async () => {
    const [b] = await calculerBlocs([occ("a", h(10), 60, { lieu: null })], config, vingt);
    expect(b.minutes).toBe(config.trajetInconnuMin);
  });
});

describe("créneau qui tient (prise de RDV)", () => {
  const horaire = [occ("a", h(10), 60)];
  it("visite collée après une visite : refusée (route 20 + marge 10 > 15 min)", async () => {
    expect(await creneauTient(occ("c", h(11, 15), 30, { lieu: CHARLESBOURG }), horaire, config, vingt)).toBe(false);
  });
  it("assez de temps : acceptée", async () => {
    expect(await creneauTient(occ("c", h(11, 30), 30, { lieu: CHARLESBOURG }), horaire, config, vingt)).toBe(true);
  });
  it("visite juste avant une autre : le temps pour s'y rendre ensuite compte aussi", async () => {
    expect(await creneauTient(occ("c", h(9), 45, { lieu: CHARLESBOURG }), horaire, config, vingt)).toBe(false);
  });
  it("appel juste après une visite : battement minimum seulement", async () => {
    const appel = (d: Date) => occ("c", d, 15, { enPersonne: false, lieu: null });
    expect(await creneauTient(appel(h(11, 15)), horaire, config, vingt)).toBe(false);
    expect(await creneauTient(appel(h(11, 30)), horaire, config, vingt)).toBe(true);
  });
  it("l'horaire d'une autre personne ne bloque pas ; une occupation sans personne bloque tout le monde", async () => {
    const c = occ("c", h(10, 15), 30, { personneId: "assistant" });
    expect(await creneauTient(c, horaire, config, vingt)).toBe(true);
    expect(await creneauTient(c, [occ("x", h(10), 60, { personneId: null })], config, vingt)).toBe(false);
  });
  it("cas clairs tranchés par le trajeteur rapide, sans appeler le trafic", async () => {
    let appels = 0;
    const trafic: Trajeteur = async (...a) => { appels++; return vingt(...a); };
    expect(await creneauTient(occ("c", h(13), 30, { lieu: CHARLESBOURG }), horaire, config, trafic, vingt)).toBe(true);
    expect(await creneauTient(occ("c", h(11, 10), 30, { lieu: CHARLESBOURG }), horaire, config, trafic, vingt)).toBe(false);
    expect(appels).toBe(0);
  });
});

describe("secours sans service de route", () => {
  it("Sainte-Foy → Charlesbourg ≈ 15 à 25 min", () => {
    const m = minutesVolOiseau(BUREAU, CHARLESBOURG);
    expect(m).toBeGreaterThan(12);
    expect(m).toBeLessThan(25);
  });
});
