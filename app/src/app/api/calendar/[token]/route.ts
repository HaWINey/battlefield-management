import { buildIcs, orgDuJetonCalendrier } from "@/lib/ics";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { organisationDisponible, reponseIndisponible } from "@/lib/organisation/statut";
import { getIdentite } from "@/lib/organisation/parametres";
import { prismaOrg } from "@/lib/organisation/db";
import { prisma } from "@/lib/prisma";
import { membreDe } from "@/lib/organisation/membres";
import { chargerEvenementsAgenda } from "@/lib/agenda/serveur";
import { idOccurrence, typeAgenda } from "@/lib/agenda/types";
import { libelleRdv, typeRdvDe } from "@/lib/leads/rdv-types";
import { rdvFicheDejaRendezVous } from "@/lib/deplacements/occupations";

export const dynamic = "force-dynamic";

/** Flux iCal des rendez-vous (abonnement Google/Apple Calendar). Protégé par jeton. */
export async function GET(_request: Request, { params }: { params: { token: string } }) {
  // Étape 7 (lot 6) : le jeton est par organisation ; c'est lui qui donne l'organisation du flux.
  const token = params.token.replace(/\.ics$/, "");
  const orgId = await orgDuJetonCalendrier(token);
  if (!orgId) return new Response("Non autorisé", { status: 401 });
  if (!(await organisationDisponible(orgId))) return reponseIndisponible(); // module 13 R15/R17
  return avecOrganisation(orgId, () => flux(orgId));
}

/** Fenêtre du flux (L2A-16) : 60 jours en arrière, 180 jours en avant, pour toutes les sources. */
const JOUR = 86_400_000;
const AVANT_J = 60;
const APRES_J = 180;

async function flux(orgId: string): Promise<Response> {
  const { db } = await prismaOrg();
  // L2A-16 : avant, les 500 PLUS ANCIENS RDV sans limite de date (les prochains disparaissaient au-delà de 500).
  const fenetre = { gte: new Date(Date.now() - AVANT_J * JOUR), lte: new Date(Date.now() + APRES_J * JOUR) };
  const [appts, leadsRdv, clientsRdv, appels, appelsSt, agenda, membres] = await Promise.all([
    db.appointment.findMany({
      where: { statut: { in: ["CONFIRME", "COMPLETE"] }, dateHeure: fenetre },
      include: { lead: { select: { title: true } } },
      orderBy: { dateHeure: "asc" },
      take: 2000,
    }),
    db.lead.findMany({
      where: { rdvAt: fenetre },
      select: {
        id: true, title: true, rdvAt: true, rdvType: true, address: true, city: true,
        appointments: { where: { statut: { not: "ANNULE" } }, select: { statut: true, dateHeure: true } },
      },
      orderBy: { rdvAt: "asc" },
      take: 2000,
    }),
    db.client.findMany({
      where: { rdvAt: fenetre },
      select: { id: true, name: true, rdvAt: true, address: true, city: true, postalCode: true },
      orderBy: { rdvAt: "asc" },
      take: 2000,
    }),
    (await prismaOrg()).db.referrer.findMany({
      where: { appelPrevuAt: { not: null, gte: new Date(Date.now() - 60 * 86_400_000) } },
      select: { id: true, nom: true, agence: true, type: true, phone: true, email: true, appelPrevuAt: true },
      take: 500,
    }),
    db.sousTraitant.findMany({
      where: { appelPrevuAt: { not: null, gte: new Date(Date.now() - 60 * 86_400_000) } },
      select: { id: true, nom: true, contactNom: true, specialite: true, phone: true, email: true, appelPrevuAt: true },
      take: 500,
    }),
    // Plan 27 : agenda d'équipe, 60 jours en arrière à 180 jours en avant (privé / bureau seulement = « Occupé »).
    chargerEvenementsAgenda(fenetre.gte, fenetre.lte),
    prisma.user.findMany({ where: membreDe(orgId), select: { id: true, name: true } }),
  ]);
  const nom = new Map(membres.map((u) => [u.id, u.name]));

  const events = [
    ...appts.map((a) => ({
      uid: a.id,
      start: a.dateHeure,
      durationMin: a.dureeMin || 30,
      // L2A-16 : titre commun (avant : « Visite soumission » même pour un appel).
      summary: libelleRdv(typeRdvDe(a.type), a.lead.title),
      location: a.adresse,
      description: a.type,
    })),
    // RDV saisi sur la fiche SANS rendez-vous seulement (L2A-16 : chaque RDV sortait deux fois), même règle que le calendrier.
    ...leadsRdv
      .filter((l) => l.rdvAt && !rdvFicheDejaRendezVous(l.rdvAt, l.appointments))
      .map((l) => ({
        uid: `rdv-lead-${l.id}`,
        start: l.rdvAt as Date,
        durationMin: 30,
        summary: libelleRdv(typeRdvDe(l.rdvType), l.title),
        location: [l.address, l.city].filter(Boolean).join(", ") || undefined,
        description: "Rendez-vous saisi depuis le CRM",
      })),
    ...clientsRdv
      .filter((c) => c.rdvAt)
      .map((c) => ({
        uid: `rdv-client-${c.id}`,
        start: c.rdvAt as Date,
        durationMin: 30,
        summary: `RDV — ${c.name}`,
        location: [c.address, c.city, c.postalCode].filter(Boolean).join(", ") || undefined,
        description: "Rendez-vous client saisi depuis le CRM",
      })),
    ...appels.map((r) => ({
      uid: `appel-partenaire-${r.id}`,
      start: r.appelPrevuAt as Date,
      durationMin: 15,
      summary: `📞 Appel partenaire — ${r.nom}${r.agence ? ` (${r.agence})` : ""}`,
      location: r.phone ?? undefined,
      description: `${r.type} — ${[r.phone, r.email].filter(Boolean).join(" · ")}\nPlanifié par l'IA des partenaires. Historique : Référencement → Échanges.`,
    })),
    ...appelsSt.map((r) => ({
      uid: `appel-sous-traitant-${r.id}`,
      start: r.appelPrevuAt as Date,
      durationMin: 15,
      summary: `📞 Appel sous-traitant — ${r.nom}${r.contactNom ? ` (${r.contactNom})` : ""}`,
      location: r.phone ?? undefined,
      description: `${r.specialite} — ${[r.phone, r.email].filter(Boolean).join(" · ")}\nPlanifié par l'IA des sous-traitants (demande de prix). Fiche : Sous-traitants → ${r.nom}.`,
    })),
    ...agenda.flatMap((e) =>
      e.occurrences.map((o) => {
        const qui = e.participantIds.length ? e.participantIds.map((id) => nom.get(id) ?? "?").join(", ") : "Toute l'équipe";
        const public_ = e.visibilite === "EQUIPE";
        return {
          uid: `agenda-${idOccurrence(e.id, o.debut).replace(/[|:.]/g, "-")}`,
          start: o.debut,
          durationMin: Math.round((o.fin.getTime() - o.debut.getTime()) / 60_000),
          summary: `${public_ ? e.titre : "Occupé"} — ${qui}`,
          location: public_ ? e.adresse : null,
          description: public_ ? [typeAgenda(e.type).label, e.notes].filter(Boolean).join("\n") : null,
          journeeEntiere: e.journeeEntiere,
        };
      }),
    ),
  ];

  const ics = buildIcs(events, await getIdentite(orgId));

  return new Response(ics, {
    status: 200,
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="rdv.ics"',
    },
  });
}
