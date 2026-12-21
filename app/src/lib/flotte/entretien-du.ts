/**
 * Entretiens dus (module Camions et santé-sécurité, étape a, 2026-12-11).
 *
 * Intervalles = réglages de l'organisation (`reglages.intervalles`), surchargés par `Vehicle.intervallesEntretien`.
 *  - km   : (dernier entretien du type).prochainKm, sinon son odomètre + km, ≤ odomètre du véhicule ;
 *  - mois : (dernier entretien du type).prochaineDate, sinon sa date + mois (ou l'ajout du véhicule), ≤ aujourd'hui ;
 *  - heures (machines, L9-04) : (dernier entretien du type).heuresMoteur (0 si aucun) + heures ; ALERTE dès 90 % de
 *    l'intervalle au compteur d'heures du véhicule (ex. 225 h pour un entretien aux 250 h) ;
 *  - avant (MM-JJ) : aucun entretien du type depuis le 1er juillet précédent, et la date limite de la saison
 *    approche (30 jours avant) ou est passée.
 * Plusieurs intervalles du MÊME type (ex. deux « AUTRE ») : l'entretien doit en plus nommer l'intervalle dans sa
 * description (libellé ou clé), sinon il les remettrait tous à zéro.
 *
 * Une échéance = UNE tâche (Todo, origine FLOTTE) au premier SUPERADMIN / ADMIN de l'organisation, avec un `sourceRef`
 * stable `entretien:<vehicleId>:<cle>:<période>` : jamais recréée si une tâche de ce sourceRef existe (ouverte OU faite).
 */
import type { Intervalle } from "./reglages";

const MS = 86_400_000;
type Jour = string; // AAAA-MM-JJ
const versDate = (j: Jour): Date => new Date(`${j}T00:00:00.000Z`);
const versJour = (d: Date): Jour => d.toISOString().slice(0, 10);
const plusJours = (j: Jour, n: number): Jour => versJour(new Date(versDate(j).getTime() + n * MS));
/** Jour (heure de Québec) d'un instant. */
export const jourQuebecDe = (d: Date): Jour =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

/** Ajoute des mois à un jour (fin de mois ramenée au dernier jour du mois visé). */
export function plusMois(j: Jour, mois: number): Jour {
  const [a, m, d] = j.split("-").map(Number);
  const total = a * 12 + (m - 1) + mois;
  const an = Math.floor(total / 12);
  const mo = total % 12;
  const dernier = new Date(Date.UTC(an, mo + 1, 0)).getUTCDate();
  return `${an}-${String(mo + 1).padStart(2, "0")}-${String(Math.min(d, dernier)).padStart(2, "0")}`;
}

const normaliser = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

export interface EntretienPourEcheance {
  type: string;
  date: Date;
  odometre: number | null;
  description?: string | null;
  prochainKm?: number | null;
  prochaineDate?: Date | null;
  /** Heures au compteur au moment de l'entretien (machines). */
  heuresMoteur?: number | null;
}

export interface VehiculePourEcheance {
  id: string;
  nom: string;
  odometre: number | null;
  /** Date d'ajout du véhicule : départ des intervalles en mois quand aucun entretien n'est inscrit. */
  creeLe?: Date | null;
  /** Compteur d'heures moteur courant (machines), sinon null. */
  heuresMoteur?: number | null;
}

/** Part de l'intervalle en heures à partir de laquelle l'entretien est signalé dû (L9-04). */
export const SEUIL_HEURES = 0.9;
const arrondi1 = (n: number) => Math.round(n * 10) / 10;
export const formatHeures = (n: number) => `${n.toLocaleString("fr-CA", { maximumFractionDigits: 1 })} h`;

export interface Echeance {
  cle: string;
  libelle: string;
  type: string;
  /** Explication courte (« 8 000 km depuis le dernier changement, odomètre 52 300 km »). */
  raison: string;
  periode: string;
  sourceRef: string;
  /** Date limite connue (AAAA-MM-JJ), sinon null (échéance en km). */
  echeance: Jour | null;
}

/**
 * Intervalles de l'organisation surchargés par ceux du véhicule (`{ cle: { km?, mois?, avant?|avantMoisJour?, libelle? } }`).
 * Une surcharge `null` ou `{ desactive: true }` retire l'intervalle pour ce véhicule ; une clé inconnue de l'organisation
 * est ajoutée si elle porte un `type` et un `libelle`.
 */
export function intervallesDuVehicule(base: Record<string, Intervalle>, surcharge: unknown): Record<string, Intervalle> {
  const res: Record<string, Intervalle> = { ...base };
  if (!surcharge || typeof surcharge !== "object" || Array.isArray(surcharge)) return res;
  for (const [cle, brut] of Object.entries(surcharge as Record<string, unknown>)) {
    if (brut === null || (typeof brut === "object" && (brut as { desactive?: unknown }).desactive === true)) {
      delete res[cle];
      continue;
    }
    if (typeof brut !== "object") continue;
    const s = brut as Record<string, unknown>;
    const depart = res[cle];
    const libelle = typeof s.libelle === "string" && s.libelle.trim() ? s.libelle.trim() : depart?.libelle;
    const type = typeof s.type === "string" && s.type.trim() ? s.type.trim() : depart?.type;
    if (!libelle || !type) continue;
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : undefined);
    const avantBrut = typeof s.avant === "string" ? s.avant : typeof s.avantMoisJour === "string" ? s.avantMoisJour : undefined;
    const iv: Intervalle = { libelle, type };
    const km = "km" in s ? num(s.km) : depart?.km;
    const heures = "heures" in s ? num(s.heures) : depart?.heures;
    const mois = "mois" in s ? num(s.mois) : depart?.mois;
    const avant = avantBrut !== undefined ? (/^\d{2}-\d{2}$/.test(avantBrut) ? avantBrut : undefined) : depart?.avant;
    if (km) iv.km = km;
    if (heures) iv.heures = heures;
    if (mois) iv.mois = mois;
    if (avant) iv.avant = avant;
    res[cle] = iv;
  }
  return res;
}

/**
 * Échéances dues d'un véhicule (fonction PURE). `aujourdhui` = jour de Québec (AAAA-MM-JJ).
 * Le résultat est stable dans une même période : même véhicule + même intervalle + même période = même `sourceRef`.
 */
export function entretiensDus(
  vehicule: VehiculePourEcheance,
  entretiens: EntretienPourEcheance[],
  intervalles: Record<string, Intervalle>,
  aujourdhui: Jour,
): Echeance[] {
  const parType = new Map<string, number>();
  for (const iv of Object.values(intervalles)) parType.set(iv.type, (parType.get(iv.type) ?? 0) + 1);
  const tries = [...entretiens].sort((a, b) => b.date.getTime() - a.date.getTime());
  const res: Echeance[] = [];

  for (const [cle, iv] of Object.entries(intervalles)) {
    const partage = (parType.get(iv.type) ?? 0) > 1;
    const duType = tries.filter((e) => {
      if (e.type !== iv.type) return false;
      if (!partage) return true;
      const d = normaliser(e.description ?? "");
      return d.includes(normaliser(iv.libelle)) || d.includes(normaliser(cle));
    });
    const dernier = duType[0];
    const ajouter = (periode: string, raison: string, echeance: Jour | null) => {
      res.push({ cle, libelle: iv.libelle, type: iv.type, raison, periode, sourceRef: `entretien:${vehicule.id}:${cle}:${periode}`, echeance });
    };

    // ── Date limite annuelle (MM-JJ) : saison du 1er juillet au 30 juin.
    if (iv.avant) {
      const [an, mo] = aujourdhui.split("-").map(Number);
      const debutSaisonAn = mo >= 7 ? an : an - 1;
      const debutSaison = `${debutSaisonAn}-07-01`;
      const moisLimite = Number(iv.avant.slice(0, 2));
      const limite = `${moisLimite >= 7 ? debutSaisonAn : debutSaisonAn + 1}-${iv.avant}`;
      const faitCetteSaison = duType.some((e) => jourQuebecDe(e.date) >= debutSaison);
      if (!faitCetteSaison && aujourdhui >= plusJours(limite, -30)) {
        ajouter(`s${debutSaisonAn}`, aujourdhui > limite ? `Date limite du ${limite} passée` : `À faire avant le ${limite}`, limite);
      }
      continue;
    }

    // ── Heures moteur (machines) : dû dès 90 % de l'intervalle.
    if (iv.heures && vehicule.heuresMoteur != null) {
      const base = dernier ? dernier.heuresMoteur ?? null : 0;
      if (base != null) {
        const prevu = arrondi1(base + iv.heures);
        if (vehicule.heuresMoteur >= arrondi1(base + iv.heures * SEUIL_HEURES)) {
          const etat = vehicule.heuresMoteur >= prevu ? "dépassé" : "90 % atteint";
          const depuis = dernier ? "" : " (aucun entretien inscrit)";
          ajouter(`h${prevu}`, `Prévu à ${formatHeures(prevu)}${depuis}, compteur à ${formatHeures(vehicule.heuresMoteur)} (${etat})`, null);
          continue;
        }
      }
    }

    // ── Kilométrage.
    if (iv.km && vehicule.odometre != null && dernier) {
      const base = dernier.prochainKm ?? (dernier.odometre != null ? dernier.odometre + iv.km : null);
      if (base != null && base <= vehicule.odometre) {
        ajouter(`km${base}`, `Prévu à ${base.toLocaleString("fr-CA")} km, odomètre à ${vehicule.odometre.toLocaleString("fr-CA")} km`, null);
        continue;
      }
    }

    // ── Mois.
    if (iv.mois) {
      const depuis = dernier ? jourQuebecDe(dernier.date) : vehicule.creeLe ? jourQuebecDe(vehicule.creeLe) : null;
      const prevue = dernier?.prochaineDate ? jourQuebecDe(dernier.prochaineDate) : depuis ? plusMois(depuis, iv.mois) : null;
      if (prevue && prevue <= aujourdhui) {
        ajouter(`d${prevue}`, dernier ? `Dernier le ${jourQuebecDe(dernier.date)}, prévu le ${prevue}` : `Jamais inscrit, prévu le ${prevue}`, prevue);
      }
    }
  }
  return res;
}

/** Titre de la tâche d'une échéance. */
export const titreEcheance = (e: Pick<Echeance, "libelle">, nomVehicule: string) => `🔧 ${e.libelle} : ${nomVehicule}`;

/**
 * Tâche périodique (job FLOTTE, dans le contexte de l'organisation) : une tâche par échéance, jamais en double.
 * Rend le nombre de tâches créées.
 */
export async function verifierEntretiensDus(maintenant: Date = new Date()): Promise<number> {
  const { prismaOrg } = await import("@/lib/organisation/db");
  const { prisma } = await import("@/lib/prisma");
  const { lireReglagesFlotte } = await import("./reglages");
  const { db, orgId } = await prismaOrg();
  const reglages = await lireReglagesFlotte(orgId);
  const vehicules = await db.vehicle.findMany({
    where: { statut: "ACTIF", actif: true },
    select: { id: true, nom: true, numeroUnite: true, odometre: true, heuresMoteur: true, createdAt: true, intervallesEntretien: true },
  });
  if (vehicules.length === 0) return 0;
  const entretiens = await db.vehicleMaintenance.findMany({
    where: { vehicleId: { in: vehicules.map((v) => v.id) } },
    select: { vehicleId: true, type: true, date: true, odometre: true, heuresMoteur: true, description: true, prochainKm: true, prochaineDate: true },
  });
  const aujourdhui = jourQuebecDe(maintenant);
  // Membership = table de la plateforme (aucune organisation) : filtrée ici par l'organisation courante.
  const responsable = await prisma.membership.findFirst({
    where: { organizationId: orgId, actif: true, role: { in: ["SUPERADMIN", "ADMIN"] }, user: { active: true } },
    orderBy: { createdAt: "asc" },
    select: { userId: true },
  });
  const uid = responsable?.userId ?? null;

  let crees = 0;
  for (const v of vehicules) {
    const ivs = intervallesDuVehicule(reglages.intervalles, v.intervallesEntretien);
    const dus = entretiensDus(
      { id: v.id, nom: v.nom, odometre: v.odometre, creeLe: v.createdAt, heuresMoteur: v.heuresMoteur == null ? null : Number(v.heuresMoteur) },
      entretiens.filter((e) => e.vehicleId === v.id).map((e) => ({ ...e, heuresMoteur: e.heuresMoteur == null ? null : Number(e.heuresMoteur) })),
      ivs,
      aujourdhui,
    );
    const nom = v.numeroUnite ? `${v.nom} (${v.numeroUnite})` : v.nom;
    for (const e of dus) {
      if (await db.todo.findFirst({ where: { sourceRef: e.sourceRef }, select: { id: true } })) continue;
      await db.todo.create({
        data: {
          organizationId: orgId,
          titre: titreEcheance(e, nom),
          description: `${e.raison}. Inscris l'entretien dans le carnet du véhicule une fois fait.`,
          echeance: e.echeance ? new Date(`${e.echeance}T12:00:00.000Z`) : null,
          origine: "FLOTTE",
          sourceRef: e.sourceRef,
          ...(uid ? { assignedToId: uid, assignations: { create: [{ organizationId: orgId, userId: uid }] } } : {}),
        },
      });
      crees++;
    }
  }
  return crees;
}
