/**
 * Déplacements entre rendez-vous — module PUR (aucun accès à la base ni au réseau : le temps de route
 * arrive par un « trajeteur »). Demandé par l'admin le 2026-11-20 : voir dans Planification le temps à prévoir
 * avant chaque RDV (depuis le RDV précédent de la même personne, sinon depuis le bureau) et refuser les
 * créneaux trop serrés (visites ET appels).
 */
import { partiesQuebec } from "@/lib/fuseau-quebec";

export interface Point {
  lat: number;
  lng: number;
}

/** Une occupation de l'horaire d'une personne (RDV, appel, événement d'agenda). */
export interface Occupation {
  id: string;
  /** Personne qui y va ; null = personne précise (bloque tout le monde). */
  personneId: string | null;
  debut: Date;
  fin: Date;
  /** Lieu (visite) ; null = appel, ou adresse inconnue. */
  lieu: Point | null;
  /** Visite sur place (true) ou appel / à distance (false). */
  enPersonne: boolean;
  libelle: string;
}

export interface ConfigDeplacements {
  adresseBureau: string;
  bureau: Point | null;
  /** Ajoutée à chaque trajet (stationnement, imprévus). */
  margeMin: number;
  /** Bloc « retour au bureau » après la dernière visite de la journée. */
  retourBureau: boolean;
  /** Temps de route avec le trafic prévu (Google) ; sinon OSRM seulement. */
  traficGoogle: boolean;
  /** Battement minimum entre deux occupations, quelles qu'elles soient. */
  tamponMin: number;
  /** Temps prévu quand le lieu de la visite ou du départ est inconnu. */
  trajetInconnuMin: number;
  /** Au-delà de cet écart avec la visite précédente, on suppose un passage au bureau. */
  retourBureauApresMin: number;
}

export const CONFIG_DEFAUT: ConfigDeplacements = {
  adresseBureau: "",
  bureau: null,
  margeMin: 10,
  retourBureau: false,
  traficGoogle: true,
  tamponMin: 30, // = TAMPON_RDV_MIN de lib/availability.ts (battement demandé par l'admin le 2026-11-20)
  trajetInconnuMin: 30,
  retourBureauApresMin: 180,
};

/** Minutes de route de `de` à `a` en partant à `depart` (sans la marge). */
export type Trajeteur = (de: Point, a: Point, depart: Date) => Promise<number>;

export type Depart =
  | { type: "bureau" }
  | { type: "rdv"; id: string; libelle: string }
  | { type: "inconnu" };

export interface BlocDeplacement {
  id: string;
  personneId: string | null;
  /** Occupation qui suit le trajet (ou qui le précède pour un retour). */
  occupationId: string;
  depuis: Depart;
  retour: boolean;
  debut: Date;
  fin: Date;
  /** Route + marge. */
  minutes: number;
  /** Minutes qui manquent : le trajet chevauche l'occupation précédente. 0 = ça passe. */
  manqueMin: number;
}

const MIN = 60_000;

function jourDe(d: Date): string {
  const q = partiesQuebec(d);
  return `${q.annee}-${q.mois}-${q.jour}`;
}

/** Même horaire : même personne, ou l'une des deux sans personne (elle bloque tout le monde). */
export function memeHoraire(a: string | null, b: string | null): boolean {
  return a === null || b === null || a === b;
}

/**
 * D'où part la personne pour se rendre à `cible` : la visite précédente du même jour (si l'écart est court),
 * sinon le bureau. Retourne aussi le point de départ (null = inconnu).
 */
export function departPour(
  cible: { debut: Date; personneId: string | null },
  autres: Occupation[],
  config: ConfigDeplacements,
): { depuis: Depart; point: Point | null; heure: Date | null } {
  const jour = jourDe(cible.debut);
  const avant = autres
    .filter((o) => o.enPersonne && o.fin <= cible.debut && jourDe(o.fin) === jour && memeHoraire(o.personneId, cible.personneId))
    .sort((x, y) => y.fin.getTime() - x.fin.getTime())[0];
  if (avant && cible.debut.getTime() - avant.fin.getTime() < config.retourBureauApresMin * MIN) {
    return avant.lieu
      ? { depuis: { type: "rdv", id: avant.id, libelle: avant.libelle }, point: avant.lieu, heure: avant.fin }
      : { depuis: { type: "inconnu" }, point: null, heure: avant.fin };
  }
  return config.bureau ? { depuis: { type: "bureau" }, point: config.bureau, heure: null } : { depuis: { type: "inconnu" }, point: null, heure: null };
}

/** Minutes à prévoir (route + marge) entre un point et un autre ; lieu inconnu = temps par défaut. */
export async function minutesTrajet(de: Point | null, a: Point | null, depart: Date, config: ConfigDeplacements, trajet: Trajeteur): Promise<number> {
  if (!de || !a) return config.trajetInconnuMin;
  return Math.ceil(await trajet(de, a, depart)) + config.margeMin;
}

/** Blocs « déplacement » à afficher avant chaque visite (et retour au bureau en option). */
export async function calculerBlocs(occupations: Occupation[], config: ConfigDeplacements, trajet: Trajeteur): Promise<BlocDeplacement[]> {
  const blocs: BlocDeplacement[] = [];
  const visites = occupations.filter((o) => o.enPersonne).sort((a, b) => a.debut.getTime() - b.debut.getTime());
  await Promise.all(
    visites.map(async (v) => {
      const autres = occupations.filter((o) => o.id !== v.id);
      const { depuis, point } = departPour(v, autres, config);
      // Heure de départ estimée pour le trafic : on part ~ le temps sans trafic avant (estimation).
      const minutes = await minutesTrajet(point, v.lieu, new Date(v.debut.getTime() - 30 * MIN), config, trajet);
      const debut = new Date(v.debut.getTime() - minutes * MIN);
      // Fin de l'occupation précédente de la même personne (n'importe quel type).
      const finPrec = autres
        .filter((o) => o.fin <= v.debut && o.debut < v.debut && memeHoraire(o.personneId, v.personneId))
        .reduce<number>((m, o) => Math.max(m, o.fin.getTime()), -Infinity);
      const manqueMin = finPrec > debut.getTime() ? Math.ceil((finPrec - debut.getTime()) / MIN) : 0;
      blocs.push({ id: `trajet-${v.id}`, personneId: v.personneId, occupationId: v.id, depuis, retour: false, debut, fin: v.debut, minutes, manqueMin });
    }),
  );

  if (config.retourBureau && config.bureau) {
    const derniers = new Map<string, Occupation>();
    for (const v of visites) derniers.set(`${v.personneId ?? "-"}|${jourDe(v.debut)}`, v);
    await Promise.all(
      [...derniers.values()].map(async (v) => {
        const minutes = await minutesTrajet(v.lieu, config.bureau, v.fin, config, trajet);
        blocs.push({ id: `retour-${v.id}`, personneId: v.personneId, occupationId: v.id, depuis: { type: "rdv", id: v.id, libelle: v.libelle }, retour: true, debut: v.fin, fin: new Date(v.fin.getTime() + minutes * MIN), minutes, manqueMin: 0 });
      }),
    );
  }
  return blocs.sort((a, b) => a.debut.getTime() - b.debut.getTime());
}

/** Écart minimum exigé entre une occupation `a` (avant) et `b` (après). */
export async function ecartRequis(a: Occupation, b: Occupation, config: ConfigDeplacements, trajet: Trajeteur): Promise<number> {
  let requis = config.tamponMin;
  if (b.enPersonne) {
    // Depuis la visite précédente ; d'un appel ou d'un événement sans lieu : depuis le bureau.
    const de = a.enPersonne ? a.lieu : config.bureau;
    requis = Math.max(requis, await minutesTrajet(de, b.lieu, a.fin, config, trajet));
  }
  return requis;
}

/**
 * L'écart tient-il ? Avec un trajeteur `rapide` (OSRM, sans trafic) on tranche d'abord les cas clairs :
 * trop court même sans trafic = non ; large marge (×1,6) = oui. Seuls les cas serrés demandent le trafic
 * (Google, payant) — le bot teste des centaines de créneaux.
 */
async function ecartSuffit(ecart: number, a: Occupation, b: Occupation, config: ConfigDeplacements, trajet: Trajeteur, rapide?: Trajeteur): Promise<boolean> {
  if (rapide) {
    const r = await ecartRequis(a, b, config, rapide);
    if (ecart < r) return false;
    if (ecart >= r * 1.6) return true;
  }
  return ecart >= (await ecartRequis(a, b, config, trajet));
}

/**
 * Le créneau `c` tient-il dans l'horaire ? Même règle pour la prise de RDV (bot, réservation en ligne)
 * que pour les avertissements du calendrier : aucun chevauchement, battement minimum, et le temps de
 * route avant et après la visite.
 */
export async function creneauTient(c: Occupation, occupations: Occupation[], config: ConfigDeplacements, trajet: Trajeteur, rapide?: Trajeteur): Promise<boolean> {
  const memes = occupations.filter((o) => o.id !== c.id && memeHoraire(o.personneId, c.personneId));
  if (memes.some((o) => o.debut < c.fin && o.fin > c.debut)) return false;
  // Côté avant : les occupations jusqu'à la visite précédente (elle couvre l'écart plus loin) ; idem après.
  const avant = memes.filter((o) => o.fin <= c.debut).sort((x, y) => y.fin.getTime() - x.fin.getTime());
  const apres = memes.filter((o) => o.debut >= c.fin).sort((x, y) => x.debut.getTime() - y.debut.getTime());
  for (const a of avant) {
    const ecart = (c.debut.getTime() - a.fin.getTime()) / MIN;
    if (ecart >= 12 * 60) break;
    if (!(await ecartSuffit(ecart, a, c, config, trajet, rapide))) return false;
    if (a.enPersonne) break;
  }
  for (const b of apres) {
    const ecart = (b.debut.getTime() - c.fin.getTime()) / MIN;
    if (ecart >= 12 * 60) break;
    if (!(await ecartSuffit(ecart, c, b, config, trajet, rapide))) return false;
    if (b.enPersonne) break;
  }
  return true;
}

/** Distance à vol d'oiseau (km). */
export function distanceKm(a: Point, b: Point): number {
  const R = 6371;
  const rad = (x: number) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Estimation de secours (aucun service de route) : route ≈ 1,35 × vol d'oiseau à 50 km/h, + 3 min. */
export function minutesVolOiseau(a: Point, b: Point): number {
  return Math.round(((distanceKm(a, b) * 1.35) / 50) * 60 + 3);
}
