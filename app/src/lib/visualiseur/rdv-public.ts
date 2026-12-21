/**
 * Réservation en ligne par lien signé (visualiseur du site). Un lien = un lead + un type de rendez-vous.
 * Réutilise les règles de disponibilité, Google Agenda et les rappels du CRM (mêmes mécanismes que l'agent ChatbotX).
 */
import { prendreRdv } from "@/lib/leads/rdv";
import { createHmac, timingSafeEqual } from "node:crypto";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId } from "@/lib/organisation/contexte";
import { journal } from "@/lib/journal";
import { proposeSlots, formatSlotFr } from "@/lib/availability";
import { sendEmail } from "@/lib/gmail";
import { texterAdmin } from "@/lib/notify-admin";
import { getIdentite } from "@/lib/organisation/parametres";
import { telephoneFormate } from "@/lib/organisation/identite";
import { courrielConfirmationRdv, sujetConfirmationRdv } from "@/lib/rdv-email";
import { creerTacheSuiviLead } from "@/lib/leads/tache-suivi";
import { urlApp } from "@/lib/config/url-app";

export type TypeRdvPublic = "visite" | "appel";

export const RDV_PUBLIC: Record<TypeRdvPublic, { titre: string; dureeMin: number; preavisH: number; typeAppt: string; libelle: string }> = {
  visite: { titre: "Visite gratuite à domicile", dureeMin: 60, preavisH: 18, typeAppt: "VISITE_SOUMISSION", libelle: "Visite gratuite à domicile — visualiseur" },
  appel: { titre: "Appel découverte", dureeMin: 15, preavisH: 2, typeAppt: "Appel", libelle: "Appel découverte — visualiseur" },
};
const JOURS_HORIZON = 14;

export function estTypeRdv(v: string): v is TypeRdvPublic {
  return v === "visite" || v === "appel";
}

function signer(leadId: string, type: string): string {
  return createHmac("sha256", process.env.AUTH_SECRET ?? "").update(`rdv:${leadId}:${type}`).digest("hex").slice(0, 24);
}
export function lienRdvValide(leadId: string, type: string, sig: string): boolean {
  const attendu = Buffer.from(signer(leadId, type));
  const recu = Buffer.from(sig ?? "");
  return Boolean(process.env.AUTH_SECRET) && attendu.length === recu.length && timingSafeEqual(attendu, recu);
}
export function lienRdv(leadId: string, type: TypeRdvPublic): string {
  const base = urlApp();
  return `${base}/rdv/${leadId}/${type}/${signer(leadId, type)}`;
}

export interface CreneauPublic { iso: string; texte: string; jour: string }

export async function creneauxPublics(type: TypeRdvPublic, maintenant = new Date(), lieu: { leadId?: string; adresse?: string } = {}): Promise<CreneauPublic[]> {
  const r = RDV_PUBLIC[type];
  // Type (visite / appel) et lead : personne assignée + temps de route (2026-11-20).
  const libres = await proposeSlots({ count: 400, daysAhead: JOURS_HORIZON, dureeMin: r.dureeMin, from: new Date(maintenant.getTime() + r.preavisH * 3600_000), type, leadId: lieu.leadId, adresse: lieu.adresse || null });
  const jour = new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", weekday: "long", day: "numeric", month: "long" });
  return libres.map((s) => ({ iso: s.start.toISOString(), texte: formatSlotFr(s), jour: jour.format(s.start) }));
}

/** Rendez-vous confirmé à venir pour ce lead (la page l'affiche au lieu de proposer des créneaux). */
export async function rdvAVenir(leadId: string, maintenant = new Date()) {
  return (await prismaOrg()).db.appointment.findFirst({ where: { leadId, statut: "CONFIRME", dateHeure: { gt: maintenant } }, orderBy: { dateHeure: "asc" } });
}

export class ErreurRdv extends Error {}

export async function reserverPublic(leadId: string, type: TypeRdvPublic, iso: string, adresse: string, maintenant = new Date()): Promise<{ texte: string }> {
  const r = RDV_PUBLIC[type];
  const lead = await (await prismaOrg()).db.lead.findUnique({ where: { id: leadId }, include: { contacts: { orderBy: { ordre: "asc" }, take: 1 } } });
  const identite = await getIdentite();
  if (!lead || lead.archivedAt) throw new ErreurRdv(`Ce lien n'est plus valide. ${identite.telephone ? `Appelez-nous au ${telephoneFormate(identite.telephone, " ")}` : "Communiquez avec nous"}.`);
  const deja = await rdvAVenir(leadId, maintenant);
  if (deja) return { texte: formatSlotFr({ start: deja.dateHeure, end: deja.dateHeure }) };
  if (type === "visite" && adresse.trim().length < 5) throw new ErreurRdv("Indiquez l'adresse de la visite.");

  const libres = await creneauxPublics(type, maintenant, { leadId, adresse: adresse.trim() || undefined });
  const choisi = libres.find((c) => c.iso === iso);
  if (!choisi) throw new ErreurRdv("Ce créneau n'est plus disponible. Choisissez-en un autre.");
  const quand = new Date(choisi.iso);

  // Rendez-vous par la fonction commune (L2A-12) : verrou (deux clients sur le même créneau = un seul réussit, 01-B25),
  // « RDV booké » depuis toute étape d'avant la soumission, en pause ou perdue (01-B13), effets de l'étape, Google,
  // rappels, relances « nouveau lead » annulées.
  const pris = await prendreRdv({
    leadId,
    quand,
    type,
    dureeMin: r.dureeMin,
    adresse: adresse.trim() || null,
    source: "en_ligne",
    acteur: { par: "le client (réservation en ligne)" },
    creneau: "exiger_libre",
    siDejaUnRdv: "refuser",
    detailGoogle: "Réservé en ligne depuis le visualiseur du site.",
    maintenant,
  });
  if (!pris.ok) {
    if (pris.code === "DEJA_UN_RDV" && pris.rdvExistant) return { texte: formatSlotFr({ start: pris.rdvExistant.quand, end: pris.rdvExistant.quand }) };
    throw new ErreurRdv(pris.code === "CRENEAU_PRIS" ? "Ce créneau n'est plus disponible. Choisissez-en un autre." : pris.error);
  }
  // Adresse donnée par le client : gardée sur la fiche si elle n'en avait pas.
  if (adresse.trim() && !lead.address) await (await prismaOrg()).db.lead.update({ where: { id: leadId }, data: { address: adresse.trim() } });

  const courriel = lead.contacts[0]?.email;
  if (courriel) {
    const prenom = lead.title.split(" ")[0] ?? "";
    await sendEmail({ to: courriel, subject: sujetConfirmationRdv(identite, quand), html: courrielConfirmationRdv(identite, prenom, quand, r.titre, type === "visite" ? adresse.trim() : "Par téléphone"), envoi: { categorie: "CLIENT_TRANSACTION", leadId, source: "confirmation de RDV réservé en ligne" } })
      .catch((e) => journal.error("[visualiseur-rdv] courriel de confirmation :", (e as Error).message));
  }
  const description = `✅ ${r.titre} réservé(e) en ligne (visualiseur) — ${lead.title} — ${choisi.texte}${lead.city ? " — " + lead.city : ""} — ${lead.phone ?? ""}`;
  await creerTacheSuiviLead({ organizationId: await getOrgId(), titre: description.slice(0, 100), description, priorite: "HAUTE", statut: "A_FAIRE", echeance: quand, leadId });
  await texterAdmin(description).catch((e) => journal.error("[visualiseur-rdv] alerte l'admin :", (e as Error).message));
  return { texte: choisi.texte };
}
