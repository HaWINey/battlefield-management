/**
 * Événements du calendrier de Planification (serveur) : tâches de chantier, RDV / appels avec la personne
 * qui y va, et blocs « déplacement » calculés (lib/deplacements). Types partagés : evenements-types.ts.
 */
import { prismaOrg } from "@/lib/organisation/db";
import { colorFromId } from "@/lib/utils";
import { calculerBlocs, type BlocDeplacement } from "@/lib/deplacements/calcul";
import { lireConfigDeplacements } from "@/lib/deplacements/config";
import { chargerOccupations, type OccupationDetaillee } from "@/lib/deplacements/occupations";
import { trajeteur } from "@/lib/deplacements/trajet";
import type { CanalCalendrier, EvenementCalendrier } from "./evenements-types";
import type { Role } from "@prisma/client";
import { evenementsAgendaVisibles } from "@/lib/agenda/serveur";
import { typeAgenda } from "@/lib/agenda/types";
import { partiesQuebec } from "@/lib/fuseau-quebec";

/** « AAAA-MM-JJ » à Québec. */
function cleJour(d: Date): string {
  const q = partiesQuebec(d);
  return `${q.annee}-${String(q.mois).padStart(2, "0")}-${String(q.jour).padStart(2, "0")}`;
}

const JOUR = 86_400_000;

function canalDe(o: OccupationDetaillee): CanalCalendrier {
  if (o.source === "partnerCall") return "partenaire";
  if (o.source === "subCall") return "sousTraitant";
  return o.enPersonne ? "visite" : "appel";
}

function texteDepuis(b: BlocDeplacement, adresseBureau: string): string {
  if (b.retour) return "Retour au bureau";
  if (b.depuis.type === "bureau") return adresseBureau ? "Depuis le bureau" : "Depuis le bureau (adresse à entrer dans Réglages)";
  if (b.depuis.type === "rdv") return `Depuis ${b.depuis.libelle}`;
  return "Départ inconnu";
}

export async function evenementsPlanification(user: { id: string; role: Role }, maintenant = new Date()): Promise<{ evenements: EvenementCalendrier[]; bureauConfigure: boolean }> {
  const { db } = await prismaOrg();
  const debut = new Date(maintenant.getTime() - 60 * JOUR);
  const fin = new Date(maintenant.getTime() + 180 * JOUR);
  const [taches, occupations, config, agenda] = await Promise.all([
    db.scheduleTask.findMany({
      where: { dateFin: { gte: debut }, dateDebut: { lte: fin } },
      orderBy: { dateDebut: "asc" },
      include: { project: { select: { id: true, name: true, address: true } } },
    }),
    chargerOccupations(debut, fin),
    lireConfigDeplacements(),
    evenementsAgendaVisibles(user, debut, fin),
  ]);

  // Blocs de déplacement : trafic Google pour les 3 prochaines semaines, OSRM pour le reste (et le passé).
  const horizonTrafic = maintenant.getTime() + 21 * JOUR;
  const proches = occupations.filter((o) => o.fin.getTime() >= maintenant.getTime() - JOUR && o.debut.getTime() <= horizonTrafic);
  const autres = occupations.filter((o) => !proches.includes(o));
  const [blocsProches, blocsAutres] = await Promise.all([
    calculerBlocs(proches, config, trajeteur({ trafic: config.traficGoogle })),
    calculerBlocs(autres, config, trajeteur({ trafic: false })),
  ]);
  const blocs = [...blocsProches, ...blocsAutres];
  const blocParOcc = new Map(blocs.filter((b) => !b.retour).map((b) => [b.occupationId, b]));

  const evenements: EvenementCalendrier[] = [
    ...taches.map((t): EvenementCalendrier => ({
      id: t.id, title: t.nom, sousTitre: t.project.name, start: t.dateDebut.toISOString(), end: t.dateFin.toISOString(),
      color: t.couleur || colorFromId(t.projectId), href: `/projets/${t.projectId}`, allDay: true, kind: "task", rawId: t.id,
      canal: "chantier", typeLibelle: "Tâche de chantier", adresse: t.project.address ?? null,
      personneId: t.assignedToUserId ?? null, assigneDirect: !!t.assignedToUserId,
    })),
    // Plan 27 : événements d'agenda d'équipe, UN par occurrence (les occupations par participant servent aux trajets).
    ...agenda.map((a): EvenementCalendrier => {
      const t = typeAgenda(a.type);
      const b = blocParOcc.get(`agenda-${a.rawId}-${a.participantIds[0] ?? "equipe"}`);
      return {
        id: `agenda-${a.rawId}`, title: a.titre, sousTitre: a.adresse ?? undefined, start: a.debut.toISOString(), end: a.fin.toISOString(),
        color: a.couleur || t.couleur, href: a.leadId ? `/leads/${a.leadId}` : a.clientId ? `/clients/${a.clientId}` : a.projectId ? `/projets/${a.projectId}` : "", allDay: a.journeeEntiere, kind: "agendaEvent", rawId: a.rawId, canal: "equipe",
        typeLibelle: a.occupe ? "Occupé" : t.label, adresse: a.adresse, telephone: null,
        personneId: a.participantIds[0] ?? null, assigneDirect: a.participantIds.length > 0, trajetMin: b?.minutes, manqueMin: b?.manqueMin,
        agenda: {
          evenementId: a.evenementId, occupe: a.occupe, type: a.type, journeeEntiere: a.journeeEntiere, notes: a.notes, visibilite: a.visibilite,
          bloqueDispos: a.bloqueDispos, recFreq: a.recFreq, recJours: a.recJours, recFin: a.recFin ? cleJour(a.recFin) : null,
          serieDebut: a.serieDebut?.toISOString() ?? null, serieFin: a.serieFin?.toISOString() ?? null, createurNom: a.createurNom,
          participantIds: a.participantIds, leadId: a.leadId, clientId: a.clientId, projectId: a.projectId, modifiable: a.modifiable,
        },
      };
    }),
    ...occupations.filter((o) => o.source !== "agendaEvent").map((o): EvenementCalendrier => {
      const b = blocParOcc.get(o.id);
      return {
        id: o.id, title: o.libelle, sousTitre: o.adresse ?? o.telephone ?? undefined, start: o.debut.toISOString(), end: o.fin.toISOString(),
        color: "", href: o.href, allDay: false, kind: o.source, rawId: o.rawId, canal: canalDe(o), typeLibelle: o.typeLibelle,
        adresse: o.adresse, telephone: o.telephone, personneId: o.personneId, assigneDirect: o.assigneDirect,
        trajetMin: b?.minutes, manqueMin: b?.manqueMin,
      };
    }),
    ...blocs.map((b): EvenementCalendrier => ({
      id: b.id, title: `${b.minutes} min`, sousTitre: texteDepuis(b, config.adresseBureau), start: b.debut.toISOString(), end: b.fin.toISOString(),
      color: "", href: "", allDay: false, canal: "trajet", typeLibelle: b.retour ? "Retour au bureau" : "Déplacement",
      personneId: b.personneId, assigneDirect: false, trajetMin: b.minutes, manqueMin: b.manqueMin, parentId: b.occupationId,
    })),
  ];
  return { evenements, bureauConfigure: !!config.bureau };
}
