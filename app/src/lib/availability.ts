import { prismaOrg } from "@/lib/organisation/db";
import { getBusySlots, type PlageGoogle } from "@/lib/gmail";
import { creneauTient, type Occupation } from "@/lib/deplacements/calcul";
import { lireConfigDeplacements } from "@/lib/deplacements/config";
import { positionAdresse, positionDe } from "@/lib/deplacements/geo";
import { chargerOccupations } from "@/lib/deplacements/occupations";
import { trajeteur } from "@/lib/deplacements/trajet";

export interface Slot {
  start: Date;
  end: Date;
}

function parseHM(hm: string): { h: number; m: number } {
  const [h, m] = hm.split(":").map(Number);
  return { h: h || 0, m: m || 0 };
}

import { instantQuebec, partiesQuebec } from "@/lib/fuseau-quebec";
import { reglesDePersonne } from "@/lib/agenda/types";

export { reglesDePersonne };

export { instantQuebec, partiesQuebec };

/**
 * Propose les prochains créneaux libres à partir des règles de disponibilité,
 * en excluant les rendez-vous déjà confirmés.
 */
export type MomentJournee = "matin" | "apres-midi" | "soir";

/**
 * Contraintes du client sur les créneaux (toutes en heure de Québec).
 * Ajouté le 2026-11-12 : sans ça, l'IA reproposait sans fin les mêmes créneaux
 * à un client qui avait dit « pas le 12, la semaine prochaine ».
 */
export interface FiltreCreneaux {
  /** Jours permis (0 = dimanche … 6 = samedi). Vide/absent = tous. */
  jours?: number[];
  /** Jours refusés (0 = dimanche … 6 = samedi). */
  joursExclus?: number[];
  /** Moments permis : matin (< 12 h), après-midi (12 h à 17 h), soir (≥ 17 h). */
  moments?: MomentJournee[];
  /**
   * Combinaisons précises : le créneau doit correspondre à AU MOINS une plage
   * (jour null = n'importe quel jour, moment null = n'importe quel moment).
   */
  plages?: { jour: number | null; moment: MomentJournee | null }[];
  /** Dates refusées, « AAAA-MM-JJ ». */
  datesExclues?: string[];
  /** Première date acceptable, « AAAA-MM-JJ ». */
  aPartirDe?: string;
  /** Débuts de créneaux déjà proposés (ms epoch) — jamais reproposés. */
  exclure?: number[];
  /** Heure de fin max (minutes depuis minuit, Québec) : le créneau doit être FINI à cette heure. */
  finMaxMinutes?: number;
  /** Nombre max de créneaux par jour (étale les propositions sur plusieurs jours). */
  maxParJour?: number;
}

export function momentDe(heure: number): MomentJournee {
  return heure < 12 ? "matin" : heure < 17 ? "apres-midi" : "soir";
}

/** Battement autour de chaque rendez-vous déjà planifié (L'admin, 2026-11-20) : 30 min avant, 30 min après. */
export const TAMPON_RDV_MIN = 30;

export type TypeDispo = "visite" | "appel";

/**
 * Plages qui s'appliquent à un type de rendez-vous : celles propres au type si au moins une existe
 * (ex. heures d'appel dans Réglages → Disponibilités), sinon les plages « tous ».
 */
export function reglesPourType<R extends { typeRdv?: string | null }>(rules: R[], type: TypeDispo): R[] {
  const propres = rules.filter((r) => r.typeRdv === type);
  if (propres.length) return propres;
  return rules.filter((r) => !r.typeRdv || r.typeRdv === "tous");
}

/**
 * Plan 27 : occupations qui comptent pour un candidat. L'indisponibilité PERSONNELLE de quelqu'un ne bloque pas un lead
 * que personne n'a encore pris (quelqu'un d'autre peut y aller) ; un événement de toute l'équipe (sans participant)
 * bloque tout. Les autres occupations suivent memeHoraire (lib/deplacements/calcul.ts).
 */
export function occupationsPourCandidat<O extends { source?: string; personneId: string | null }>(occupations: O[], personneId: string | null): O[] {
  return occupations.filter((o) => personneId !== null || o.source !== "agendaEvent" || o.personneId === null);
}

/** Demain (heure de Québec), « AAAA-MM-JJ ». */
export function demainQuebecCle(maintenant = new Date()): string {
  const q = partiesQuebec(maintenant);
  const d = new Date(Date.UTC(q.annee, q.mois - 1, q.jour + 1));
  return cleJourQuebec(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/** Élargit chaque occupation du battement (avant et après). */
export function elargirOccupations(busy: { start: Date; end: Date }[], tamponMin = TAMPON_RDV_MIN): { start: Date; end: Date }[] {
  const t = tamponMin * 60_000;
  return busy.map((b) => ({ start: new Date(b.start.getTime() - t), end: new Date(b.end.getTime() + t) }));
}

export function cleJourQuebec(annee: number, mois: number, jour: number): string {
  return `${annee}-${String(mois).padStart(2, "0")}-${String(jour).padStart(2, "0")}`;
}

/**
 * L2A-17 (prudent, question Q2 non tranchée) : plages Google qui comptent encore. Le CRM écrit ses propres RDV dans ce
 * calendrier ; ils sont déjà dans l'horaire (avec la bonne personne), et leur copie Google bloquait toute l'équipe une
 * seconde fois. Seule est écartée une plage reconnue SANS AMBIGUÏTÉ : son identifiant d'événement est celui enregistré
 * sur un rendez-vous CONFIRMÉ du CRM, à la même heure. Tout le reste (événements externes, RDV déplacé dont Google n'a
 * pas suivi, marque « crm » sans rendez-vous connu) reste occupé pour tout le monde. Fonction pure.
 */
export function plagesGoogleExternes(plages: PlageGoogle[], rdvCrm: { googleEventId: string | null; dateHeure: Date }[]): PlageGoogle[] {
  const debutDe = new Map<string, number>();
  for (const r of rdvCrm) if (r.googleEventId) debutDe.set(r.googleEventId, r.dateHeure.getTime());
  return plages.filter((p) => !(p.eventId && debutDe.has(p.eventId) && Math.abs(debutDe.get(p.eventId)! - p.start.getTime()) < 60_000));
}

/**
 * L2A-18 : débuts candidats d'une journée, toutes plages confondues, triés et sans doublon (deux plages qui se
 * chevauchent proposaient deux fois la même heure, et une plage saisie après une autre sortait ses heures après).
 * Fonction pure : `regles` = plages du jour, `instant(h, m)` = l'instant de Québec de cette heure ce jour-là.
 */
export function debutsDuJour(regles: { heureDebut: string; heureFin: string }[], dureeMin: number, instant: (h: number, m: number) => Date): Date[] {
  const vus = new Set<number>();
  const debuts: Date[] = [];
  for (const rule of [...regles].sort((a, b) => a.heureDebut.localeCompare(b.heureDebut))) {
    const { h: sh, m: sm } = parseHM(rule.heureDebut);
    const { h: eh, m: em } = parseHM(rule.heureFin);
    const fin = instant(eh, em).getTime();
    for (let t = instant(sh, sm).getTime(); t + dureeMin * 60_000 <= fin; t += dureeMin * 60_000) {
      if (vus.has(t)) continue;
      vus.add(t);
      debuts.push(new Date(t));
    }
  }
  return debuts.sort((a, b) => a.getTime() - b.getTime());
}

/**
 * L2A-18 : la nouvelle plage chevauche-t-elle une plage existante du même jour, de la même personne (null = horaire de
 * l'entreprise) et du même type ? Des types différents ne se doublent pas (des plages « appel » REMPLACENT les plages
 * « tous » pour les appels, reglesPourType) : seules deux plages du même type se chevauchent vraiment. Fonction pure ;
 * retourne la plage en conflit ou null.
 */
export function plageEnConflit<R extends { jourSemaine: number; heureDebut: string; heureFin: string; typeRdv: string; userId: string | null }>(
  nouvelle: { jourSemaine: number; heureDebut: string; heureFin: string; typeRdv: string; userId: string | null },
  existantes: R[],
): R | null {
  return (
    existantes.find(
      (r) =>
        r.jourSemaine === nouvelle.jourSemaine &&
        (r.userId ?? null) === (nouvelle.userId ?? null) &&
        (r.typeRdv || "tous") === (nouvelle.typeRdv || "tous") &&
        r.heureDebut < nouvelle.heureFin &&
        nouvelle.heureDebut < r.heureFin,
    ) ?? null
  );
}

/** Options de proposeSlots liées au déplacement (2026-11-20). */
export interface OptionsDeplacement {
  /** Lead visé : la personne qui lui est assignée et son adresse servent au calcul. */
  leadId?: string;
  /** Adresse de la visite (prioritaire sur celle du lead). */
  adresse?: string | null;
  /** Personne qui irait au RDV (prioritaire sur la personne assignée au lead) — porte-à-porte, plan 18 T2.6. */
  personneId?: string | null;
}

export async function proposeSlots(opts: { daysAhead?: number; count?: number; dureeMin?: number; from?: Date; filtre?: FiltreCreneaux; type?: TypeDispo } & OptionsDeplacement = {}): Promise<Slot[]> {
  const daysAhead = opts.daysAhead ?? 14;
  const count = opts.count ?? 3;
  const dureeMin = opts.dureeMin ?? 30;
  const from = opts.from ?? new Date();
  const filtre = opts.filtre ?? {};
  const exclure = new Set(filtre.exclure ?? []);
  const type = opts.type ?? "visite";

  const toutes = await (await prismaOrg()).db.availabilityRule.findMany({ where: { actif: true } });

  const horizon = new Date(from);
  horizon.setDate(horizon.getDate() + daysAhead);

  // Qui irait au RDV et où (lead assigné, adresse) : sans ça, l'horaire de tout le monde compte.
  const lead = opts.leadId
    ? await (await prismaOrg()).db.lead.findUnique({ where: { id: opts.leadId }, select: { assignedToId: true, lat: true, lng: true, address: true, city: true } })
    : null;
  const personneId = opts.personneId ?? lead?.assignedToId ?? null;
  // Plan 27 : horaire de travail propre à la personne (s'il existe), sinon celui de l'entreprise.
  const rules = reglesPourType(reglesDePersonne(toutes, personneId), type);
  if (rules.length === 0) return [];
  const enPersonne = type !== "appel";
  const config = await lireConfigDeplacements();
  const destination = !enPersonne
    ? null
    : opts.adresse?.trim()
      ? (await positionAdresse(opts.adresse)) ?? (lead ? await positionDe({ lat: lead.lat, lng: lead.lng, adresse: lead.address, ville: lead.city }) : null)
      : lead ? await positionDe({ lat: lead.lat, lng: lead.lng, adresse: lead.address, ville: lead.city }) : null;

  const [occupations, googleTout] = await Promise.all([
    // RDV (y compris ceux saisis sur une fiche lead ou client), appels planifiés ; positions seulement si utiles.
    chargerOccupations(from, horizon, { statuts: ["CONFIRME"], positions: !!destination }),
    // Plages occupées de l'agenda Google — évite de proposer un créneau pris ailleurs
    getBusySlots(new Date(from.getTime() - 3600_000), horizon),
  ]);
  // L2A-17 : copies Google des RDV du CRM (déjà dans `occupations`) écartées, seulement si reconnues par leur identifiant.
  const idsGoogle = googleTout.map((b) => b.eventId).filter((x): x is string => !!x);
  const rdvCrm = idsGoogle.length
    ? await (await prismaOrg()).db.appointment.findMany({ where: { statut: "CONFIRME", googleEventId: { in: idsGoogle } }, select: { googleEventId: true, dateHeure: true } })
    : [];
  const googleBusy = plagesGoogleExternes(googleTout, rdvCrm);
  const horaire: Occupation[] = [
    ...occupationsPourCandidat(occupations, personneId),
    ...googleBusy.map((b, i) => ({ id: `google-${i}`, personneId: null, debut: b.start, fin: b.end, lieu: null, enPersonne: false, libelle: "Agenda Google" })),
  ];
  // Battement minimum (dispo-appels : 30 min avant et après) + temps de route réel avant et après une visite.
  const trajet = trajeteur({ trafic: config.traficGoogle });

  // Les règles (« 17:00 à 21:00 ») sont en HEURE DE QUÉBEC. Le conteneur tourne en UTC : avec
  // setHours()/getDay(), les créneaux sortaient 4 à 5 h trop tôt (17 h devenait midi). Corrigé le 2026-11-10.
  const slots: Slot[] = [];
  const depart = partiesQuebec(from);

  for (let d = 0; d <= daysAhead && slots.length < count; d++) {
    // Jour civil à Québec (Date.UTC normalise les débordements de mois).
    const civil = new Date(Date.UTC(depart.annee, depart.mois - 1, depart.jour + d));
    const [annee, mois, jour, dow] = [civil.getUTCFullYear(), civil.getUTCMonth() + 1, civil.getUTCDate(), civil.getUTCDay()];
    const cle = cleJourQuebec(annee, mois, jour);
    if (filtre.jours?.length && !filtre.jours.includes(dow)) continue;
    if (filtre.joursExclus?.includes(dow)) continue;
    if (filtre.datesExclues?.includes(cle)) continue;
    if (filtre.aPartirDe && cle < filtre.aPartirDe) continue;
    let duJour = 0;
    // L2A-18 : plages du jour triées par heure de début, débuts dédoublonnés et dans l'ordre.
    const debuts = debutsDuJour(rules.filter((r) => r.jourSemaine === dow), dureeMin, (h, m) => instantQuebec(annee, mois, jour, h, m));
    for (const slotStart of debuts) {
      if (slots.length >= count) break;
      const slotEnd = new Date(slotStart.getTime() + dureeMin * 60000);
      const okFiltre =
        (!filtre.moments?.length || filtre.moments.includes(momentDe(partiesQuebec(slotStart).heure))) &&
        (!filtre.plages?.length ||
          filtre.plages.some((p) => (p.jour === null || p.jour === dow) && (p.moment === null || p.moment === momentDe(partiesQuebec(slotStart).heure)))) &&
        !exclure.has(slotStart.getTime()) &&
        (filtre.finMaxMinutes === undefined || (() => { const q = partiesQuebec(slotStart); return q.heure * 60 + q.minute + dureeMin <= filtre.finMaxMinutes!; })()) &&
        (!filtre.maxParJour || duJour < filtre.maxParJour);
      if (
        slotStart > from &&
        okFiltre &&
        (await creneauTient(
          { id: "candidat", personneId, debut: new Date(slotStart), fin: slotEnd, lieu: destination, enPersonne, libelle: "" },
          horaire,
          config,
          trajet,
          config.traficGoogle ? trajeteur({ trafic: false }) : undefined,
        ))
      ) {
        slots.push({ start: new Date(slotStart), end: slotEnd });
        duJour++;
      }
    }
  }
  // Jours parcourus dans l'ordre et débuts triés : déjà dans l'ordre ; tri gardé par sûreté.
  return slots.sort((a, b) => a.start.getTime() - b.start.getTime()).slice(0, count);
}

/** Formatte un créneau en français (ex. « mardi 8 juillet à 14 h »). */
export function formatSlotFr(slot: Slot): string {
  const f = new Intl.DateTimeFormat("fr-CA", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "America/Toronto" });
  return f.format(slot.start).replace(":", " h ");
}
