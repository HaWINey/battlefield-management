/**
 * Toutes les occupations de l'horaire sur une période, avec QUI y va et OÙ : base commune du calendrier
 * (Planification) et de la prise de RDV (lib/availability.ts).
 *  - RDV (Appointment confirmé ou complété) : assigné du RDV, sinon assigné du lead ; lieu = adresse du RDV,
 *    sinon position / adresse du lead ;
 *  - RDV saisi sur la fiche d'un lead (Lead.rdvAt) sans Appointment (ni confirmé, ni fait / absent à la même heure) ;
 *  - RDV saisi sur la fiche d'un client (Client.rdvAt ; responsable du client, sinon de son lead) — avant le
 *    2026-11-20 ils ne bloquaient rien ;
 *  - appels partenaires / sous-traitants planifiés par l'IA (15 min, personne précise = bloque tout le monde) ;
 *  - événements d'agenda d'équipe qui bloquent les créneaux (plan 27) : une occupation PAR PARTICIPANT et par
 *    occurrence (sans participant = toute l'équipe, personneId null) ; rawId = « id|début de l'occurrence ».
 */
import { prismaOrg } from "@/lib/organisation/db";
import type { Occupation } from "./calcul";
import { positionAdresse, positionDe } from "./geo";
import { chargerEvenementsAgenda } from "@/lib/agenda/serveur";
import { idOccurrence, typeAgenda } from "@/lib/agenda/types";

export type SourceOccupation = "appointment" | "leadRdv" | "clientRdv" | "partnerCall" | "subCall" | "agendaEvent";

export interface OccupationDetaillee extends Occupation {
  source: SourceOccupation;
  rawId: string;
  /** Fiche à ouvrir. */
  href: string;
  adresse: string | null;
  telephone: string | null;
  /** Type affiché (« Visite », « Appel », « Prise de mesures »…). */
  typeLibelle: string;
  /** Assigné choisi sur le RDV lui-même (sinon hérité du lead). */
  assigneDirect: boolean;
  statut: string | null;
}

/** Un RDV est « sur place » sauf un appel. */
export function estEnPersonne(type: string | null | undefined): boolean {
  return !/appel/i.test(type ?? "");
}

/**
 * RDV saisi sur la fiche (Lead.rdvAt) déjà représenté par un rendez-vous (L2A-16, L2A-19) : le lead a un rendez-vous
 * CONFIRME, ou un rendez-vous non annulé (fait, client absent…) à la même heure. Sinon le même RDV sortait deux fois
 * (calendrier, flux iCal). Fonction pure, partagée par le calendrier et le flux iCal.
 */
export function rdvFicheDejaRendezVous(rdvAt: Date, rendezVous: { statut: string; dateHeure: Date }[]): boolean {
  return rendezVous.some((r) => r.statut === "CONFIRME" || (r.statut !== "ANNULE" && r.dateHeure.getTime() === rdvAt.getTime()));
}

function libelleType(type: string | null | undefined): string {
  if (!type) return "Visite";
  if (type === "VISITE_SOUMISSION") return "Visite";
  return type;
}

export async function chargerOccupations(debut: Date, fin: Date, opts: { statuts?: string[]; positions?: boolean } = {}): Promise<OccupationDetaillee[]> {
  const { db } = await prismaOrg();
  const statuts = opts.statuts ?? ["CONFIRME", "COMPLETE"];
  const positions = opts.positions ?? true;
  const fenetre = { gte: new Date(debut.getTime() - 12 * 3_600_000), lte: fin };

  const [appts, leads, clients, partenaires, sousTraitants, agenda] = await Promise.all([
    db.appointment.findMany({
      where: { statut: { in: statuts }, dateHeure: fenetre },
      include: { lead: { select: { id: true, title: true, assignedToId: true, lat: true, lng: true, address: true, city: true, phone: true } } },
      orderBy: { dateHeure: "asc" },
    }),
    db.lead.findMany({
      where: { rdvAt: fenetre },
      select: { id: true, title: true, rdvAt: true, rdvType: true, assignedToId: true, lat: true, lng: true, address: true, city: true, phone: true, appointments: { where: { statut: { not: "ANNULE" } }, select: { statut: true, dateHeure: true } } },
    }),
    db.client.findMany({
      where: { rdvAt: fenetre },
      select: { id: true, name: true, rdvAt: true, address: true, city: true, phone: true, assignedToId: true, leads: { where: { assignedToId: { not: null } }, select: { assignedToId: true }, take: 1, orderBy: { updatedAt: "desc" } } },
    }),
    db.referrer.findMany({ where: { appelPrevuAt: fenetre }, select: { id: true, nom: true, agence: true, phone: true, appelPrevuAt: true } }),
    db.sousTraitant.findMany({ where: { appelPrevuAt: fenetre }, select: { id: true, nom: true, contactNom: true, specialite: true, phone: true, appelPrevuAt: true } }),
    chargerEvenementsAgenda(fenetre.gte, fin, { bloquantsSeulement: true }),
  ]);

  const MIN = 60_000;
  const liste: OccupationDetaillee[] = [];
  const leadsAvecAppt = new Set(appts.filter((a) => a.statut === "CONFIRME").map((a) => a.leadId));

  await Promise.all([
    ...appts.map(async (a) => {
      const enPersonne = estEnPersonne(a.type);
      const lieu = !enPersonne || !positions ? null : a.adresse ? (await positionAdresse(a.adresse)) ?? (await positionDe({ lat: a.lead.lat, lng: a.lead.lng, adresse: a.lead.address, ville: a.lead.city })) : await positionDe({ lat: a.lead.lat, lng: a.lead.lng, adresse: a.lead.address, ville: a.lead.city });
      liste.push({
        id: a.id, source: "appointment", rawId: a.id, personneId: a.assigneeId ?? a.lead.assignedToId ?? null, assigneDirect: !!a.assigneeId,
        debut: a.dateHeure, fin: new Date(a.dateHeure.getTime() + (a.dureeMin || 30) * MIN), lieu, enPersonne,
        libelle: a.lead.title, href: `/leads/${a.lead.id}`, adresse: a.adresse ?? ([a.lead.address, a.lead.city].filter(Boolean).join(", ") || null),
        telephone: a.lead.phone, typeLibelle: libelleType(a.type), statut: a.statut,
      });
    }),
    ...leads
      .filter((l) => l.rdvAt && !leadsAvecAppt.has(l.id) && !rdvFicheDejaRendezVous(l.rdvAt, l.appointments))
      .map(async (l) => {
        const enPersonne = estEnPersonne(l.rdvType);
        const lieu = enPersonne && positions ? await positionDe({ lat: l.lat, lng: l.lng, adresse: l.address, ville: l.city }) : null;
        liste.push({
          id: `rdv-${l.id}`, source: "leadRdv", rawId: l.id, personneId: l.assignedToId ?? null, assigneDirect: false,
          debut: l.rdvAt!, fin: new Date(l.rdvAt!.getTime() + (enPersonne ? 60 : 15) * MIN), lieu, enPersonne,
          libelle: l.title, href: `/leads/${l.id}`, adresse: [l.address, l.city].filter(Boolean).join(", ") || null,
          telephone: l.phone, typeLibelle: l.rdvType?.trim() || "Visite", statut: null,
        });
      }),
    ...clients.map(async (c) => {
      const lieu = positions ? await positionDe({ adresse: c.address, ville: c.city }) : null;
      liste.push({
        id: `client-${c.id}`, source: "clientRdv", rawId: c.id, personneId: c.assignedToId ?? c.leads[0]?.assignedToId ?? null, assigneDirect: false,
        debut: c.rdvAt!, fin: new Date(c.rdvAt!.getTime() + 60 * MIN), lieu, enPersonne: true,
        libelle: c.name, href: `/clients/${c.id}`, adresse: [c.address, c.city].filter(Boolean).join(", ") || null,
        telephone: c.phone, typeLibelle: "RDV client", statut: null,
      });
    }),
  ]);

  // Événements d'agenda (plan 27) : avec une adresse = en personne (temps de route compté) ; sinon un bloc sans lieu.
  await Promise.all(
    agenda.map(async (e) => {
      const lieu = e.adresse && positions ? await positionAdresse(e.adresse) : null;
      const personnes: (string | null)[] = e.participantIds.length ? e.participantIds : [null];
      for (const o of e.occurrences) {
        const rawId = idOccurrence(e.id, o.debut);
        for (const p of personnes) {
          liste.push({
            id: `agenda-${rawId}-${p ?? "equipe"}`, source: "agendaEvent", rawId, personneId: p, assigneDirect: !!p,
            debut: o.debut, fin: o.fin, lieu, enPersonne: !!e.adresse,
            // Privé ou bureau seulement : ni titre ni adresse ici (ces occupations servent aussi aux trajets et au MCP).
            libelle: e.visibilite === "EQUIPE" ? e.titre : "Occupé", href: "/planification", adresse: e.visibilite === "EQUIPE" ? e.adresse : null, telephone: null,
            typeLibelle: e.visibilite === "EQUIPE" ? typeAgenda(e.type).label : "Occupé", statut: null,
          });
        }
      }
    }),
  );

  for (const r of partenaires) {
    liste.push({
      id: `appel-${r.id}`, source: "partnerCall", rawId: r.id, personneId: null, assigneDirect: false,
      debut: r.appelPrevuAt!, fin: new Date(r.appelPrevuAt!.getTime() + 15 * MIN), lieu: null, enPersonne: false,
      libelle: `${r.nom}${r.agence ? ` (${r.agence})` : ""}`, href: "/referencement", adresse: null, telephone: r.phone,
      typeLibelle: "Appel partenaire", statut: null,
    });
  }
  for (const r of sousTraitants) {
    liste.push({
      id: `appel-st-${r.id}`, source: "subCall", rawId: r.id, personneId: null, assigneDirect: false,
      debut: r.appelPrevuAt!, fin: new Date(r.appelPrevuAt!.getTime() + 15 * MIN), lieu: null, enPersonne: false,
      libelle: `${r.nom}${r.contactNom ? ` (${r.contactNom})` : ""} · ${r.specialite}`, href: `/sous-traitants/${r.id}`, adresse: null, telephone: r.phone,
      typeLibelle: "Appel sous-traitant", statut: null,
    });
  }
  return liste.sort((a, b) => a.debut.getTime() - b.debut.getTime());
}
