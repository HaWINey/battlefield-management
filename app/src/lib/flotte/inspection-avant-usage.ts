/**
 * QR sur chaque machine (L9-05, 2026-12-22). Logique PURE : inspection avant usage, bons de travail, jeton du QR.
 * - Inspection avant usage = `VehicleInspection.genre` AVANT_USAGE (la vérification hebdomadaire reste HEBDO).
 * - Un point échoué ou un bris déclaré ouvre un bon de travail : `VehicleMaintenance` REPARATION au statut OUVERT ;
 *   `Vehicle.enReparation` reste vrai tant qu'un bon est ouvert.
 * - Le jeton du QR ne sert qu'à TROUVER la machine dans l'organisation de la session (page /m/machine/<jeton>, connectée).
 */
export const GENRE_HEBDO = "HEBDO";
export const GENRE_AVANT_USAGE = "AVANT_USAGE";
export const BON_OUVERT = "OUVERT";
export const BON_FAIT = "FAIT";

export interface PointAvantUsage {
  cle: string;
  libelle: string;
}

const point = (libelle: string): PointAvantUsage => ({
  cle: libelle.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, ""),
  libelle,
});

/**
 * Points de départ, communs à toutes les machines (pelle, chargeuse, rouleau, remorque…). Les gabarits par type de machine
 * (réglage de l'organisation) restent à faire : ces points couvrent le tour de la machine qu'on fait avant de la démarrer.
 */
export const POINTS_AVANT_USAGE: PointAvantUsage[] = [
  point("Niveaux : huile moteur, hydraulique, refroidissement"),
  point("Aucune fuite sous la machine"),
  point("Chenilles ou pneus en bon état"),
  point("Godet, attache rapide et goupilles"),
  point("Boyaux et vérins sans dommage"),
  point("Ceinture, cabine, vitres et rétroviseurs"),
  point("Alarme de recul, klaxon et feux"),
  point("Témoins au tableau de bord après démarrage"),
  point("Extincteur présent"),
];

export interface ReponseAvantUsage {
  cle: string;
  ok: boolean;
  note?: string | null;
}

export interface PointNote extends PointAvantUsage {
  ok: boolean;
  note?: string;
}

export type VerdictInspection = { ok: true; points: PointNote[]; echecs: PointNote[] } | { ok: false; error: string };

/** Une réponse par point attendu ; un point échoué exige une note (ce qui ne va pas). */
export function evaluerInspection(attendus: PointAvantUsage[], reponses: ReponseAvantUsage[] | null | undefined): VerdictInspection {
  const parCle = new Map((Array.isArray(reponses) ? reponses : []).map((r) => [String(r?.cle ?? ""), r]));
  const points: PointNote[] = [];
  for (const p of attendus) {
    const r = parCle.get(p.cle);
    if (!r || typeof r.ok !== "boolean") return { ok: false, error: `Réponds « OK » ou « Problème » pour : ${p.libelle}.` };
    const note = String(r.note ?? "").trim().slice(0, 1000);
    if (!r.ok && !note) return { ok: false, error: `Décris le problème pour : ${p.libelle}.` };
    points.push({ cle: p.cle, libelle: p.libelle, ok: r.ok, ...(note ? { note } : {}) });
  }
  return { ok: true, points, echecs: points.filter((p) => !p.ok) };
}

/** Texte du bon de travail ouvert par une inspection avant usage échouée. */
export function descriptionBonInspection(echecs: PointNote[], par: string): string {
  return [`Inspection avant usage par ${par} : point(s) à réparer.`, ...echecs.map((p) => `• ${p.libelle} : ${p.note ?? ""}`)].join("\n").slice(0, 4000);
}

/** La machine est « en réparation » tant qu'au moins un bon de travail est ouvert. */
export function enReparationSelon(bonsOuverts: number): boolean {
  return bonsOuverts > 0;
}

/** Jeton du QR : 22 à 64 caractères base64url (le jeton créé fait 22 caractères, 128 bits). */
export function jetonValide(jeton: unknown): jeton is string {
  return typeof jeton === "string" && /^[A-Za-z0-9_-]{22,64}$/.test(jeton);
}

/** Lien du QR (page connectée du terrain). */
export function lienMachine(base: string, jeton: string): string {
  return `${base.replace(/\/$/, "")}/m/machine/${jeton}`;
}

/** Filtre de la recherche par jeton (le client Prisma de la session l'exécute). */
export interface FiltreJeton {
  jetonQr: string;
  organizationId: string;
}

/**
 * Machine d'un jeton DANS l'organisation de la session. Jeton mal formé, inconnu, ou d'une autre organisation : null
 * (la page répond le même 404 dans les trois cas). Le client est déjà filtré par organisation (prismaOrg) ; le filtre
 * explicite sur organizationId est une ceinture de plus. `chercher` = `(where) => db.vehicle.findFirst({ where, select })`.
 */
export async function trouverMachineParJeton<T>(orgId: string, jeton: unknown, chercher: (where: FiltreJeton) => Promise<T | null>): Promise<T | null> {
  if (!jetonValide(jeton) || !orgId) return null;
  return chercher({ jetonQr: jeton, organizationId: orgId });
}
