/**
 * L2A-13, point 10 — Anciens « RDV de fiche » : leads avec une date de RDV FUTURE (Lead.rdvAt) mais AUCUN rendez-vous
 * confirmé (Appointment). Avant la fonction commune lib/leads/rdv.ts, la fiche, le formulaire du lead et le calendrier
 * écrivaient seulement la date : ces RDV n'ont ni vrai rendez-vous, ni endroit, ni événement Google.
 *
 *   scripts/crm-script.sh app/scripts/rdv-fiches-vers-appointments.ts                 # APERÇU (défaut) : liste, n'écrit RIEN
 *   scripts/crm-script.sh app/scripts/rdv-fiches-vers-appointments.ts --appliquer     # crée les rendez-vous
 *   options : --org=<organizationId> (une seule entreprise)
 *
 * Question Q4 de l'admin NON TRANCHÉE : montrer l'aperçu à l'admin avant tout --appliquer.
 *
 * Avec --appliquer, pour chaque lead listé :
 *  - un Appointment CONFIRME est créé à la même heure (type tiré de Lead.rdvType : appel ou visite ; durée 15 ou 30 min ;
 *    lieu = adresse du lead pour une visite) ;
 *  - AUCUN événement Google, AUCUN message au client, AUCUN nouveau rappel : les rappels RAPPEL_RDV déjà en attente du lead
 *    reçoivent seulement l'appointmentId (ils partiront une fois, comme prévu) ;
 *  - l'étape et la fiche du lead ne changent pas.
 * Ajouts seulement. La liste des ids créés est écrite à la fin (pour les remettre ANNULE au besoin :
 *   UPDATE "Appointment" SET statut = 'ANNULE' WHERE id IN (…); et retirer appointmentId des rappels si nécessaire).
 * IDEMPOTENT : un lead qui a déjà un rendez-vous confirmé à venir est sauté.
 */
import { Prisma, PrismaClient } from "@prisma/client";
import { DUREE_DEFAUT, TYPE_APPT, typeRdvDe } from "../src/lib/leads/rdv-types";

const arg = (nom: string) => process.argv.find((a) => a.startsWith(`--${nom}=`))?.split("=")[1];
const drapeau = (nom: string) => process.argv.includes(`--${nom}`);

const quand = (d: Date) =>
  new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);

async function main() {
  const appliquer = drapeau("appliquer");
  const org = arg("org");
  const maintenant = new Date();
  const prisma = new PrismaClient();
  try {
    const leads = await prisma.lead.findMany({
      where: {
        rdvAt: { gt: maintenant },
        archivedAt: null,
        ...(org ? { organizationId: org } : {}),
        appointments: { none: { statut: "CONFIRME", dateHeure: { gt: maintenant } } },
      },
      select: { id: true, organizationId: true, title: true, stage: true, rdvAt: true, rdvType: true, address: true, city: true },
      orderBy: { rdvAt: "asc" },
    });

    process.stdout.write(`${appliquer ? "APPLICATION" : "APERÇU (rien n'est écrit ; --appliquer pour créer)"} — ${leads.length} lead(s) avec une date de RDV future sans rendez-vous\n\n`);
    const crees: string[] = [];
    for (const l of leads) {
      const type = typeRdvDe(l.rdvType);
      const adresse = type === "visite" ? [l.address, l.city].filter(Boolean).join(", ") || null : null;
      const rappels = await prisma.scheduledJob.findMany({
        where: { organizationId: l.organizationId, type: "RAPPEL_RDV", status: "PENDING", payload: { path: ["leadId"], equals: l.id } },
        select: { id: true, payload: true },
      });
      const aRelier = rappels.filter((r) => !(r.payload as { appointmentId?: string } | null)?.appointmentId);
      process.stdout.write(
        `• ${l.title} (${l.id}) — ${quand(l.rdvAt!)} — ${type}${l.rdvType ? ` (« ${l.rdvType} »)` : ""} — étape ${l.stage} — ${aRelier.length} rappel(s) en attente${adresse ? ` — ${adresse}` : ""}\n`,
      );
      if (!appliquer) continue;
      const appt = await prisma.appointment.create({
        data: { organizationId: l.organizationId, leadId: l.id, dateHeure: l.rdvAt!, dureeMin: DUREE_DEFAUT[type], type: TYPE_APPT[type], adresse, statut: "CONFIRME" },
      });
      crees.push(appt.id);
      for (const r of aRelier) {
        const payload = { ...((r.payload as Prisma.JsonObject | null) ?? {}), appointmentId: appt.id };
        await prisma.scheduledJob.update({ where: { id: r.id }, data: { payload } });
      }
      await prisma.activity.create({
        data: { organizationId: l.organizationId, leadId: l.id, type: "NOTE", contenu: `📅 Rendez-vous de la fiche (${quand(l.rdvAt!)}) inscrit à l'horaire — rattrapage L2A-13, aucun message envoyé` },
      });
    }
    if (appliquer) process.stdout.write(`\n${crees.length} rendez-vous créé(s). Ids (pour un retour) :\n${crees.join("\n")}\n`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  process.stderr.write(`✗ ${(e as Error).message}\n`);
  process.exit(1);
});
