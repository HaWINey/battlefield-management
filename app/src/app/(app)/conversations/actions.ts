"use server";
import { exigerFonctionActive } from "@/lib/acces/droits";

import { action } from "@/server/action";
import { lireDateHeureQuebec } from "@/lib/leads/rdv-requis";
import { textoPermisMaintenant } from "@/lib/heures-silence";
import { annulerEnvoiPlanifie, envoyerCourrielLead, envoyerTexteLead, planifierEnvoiLead } from "@/lib/conversations/envoi-lead";

interface Res { ok: boolean; error?: string }

// L2A-23 : dans le cadre action() (rôle vérifié, erreurs traduites). Les refus de la garde d'envoi (désabonné, prix,
// lead archivé) et les pannes restent renvoyés en clair, comme avant.

/** Envoie (ou valide) un message au lead par SMS et le journalise. */
export const sendLeadMessage = action({ nom: "conversations.sendLeadMessage", roles: ["SUPERADMIN", "ADMIN", "OFFICE"] }, () => async (_user, leadId: string, text: string): Promise<Res & { avertissement?: string }> => {
  await exigerFonctionActive("crm"); // module 13 R6 (fonction incluse, côté serveur)
  try {
    const r = await envoyerTexteLead(leadId, text);
    // L2A-39 : un envoi MANUEL après 20 h (ou avant 8 h) part quand même (décision n° 4 en attente : avertir seulement).
    if (r.ok && !textoPermisMaintenant(new Date())) {
      return { ...r, avertissement: "Texto envoyé hors des heures permises (rien après 20 h ni avant 8 h, heure de Québec) : la prochaine fois, planifie-le pour le matin." };
    }
    return r;
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
});

/** Envoie un courriel au lead et le journalise. */
export const sendLeadEmail = action({ nom: "conversations.sendLeadEmail", roles: ["SUPERADMIN", "ADMIN", "OFFICE"] }, () => async (_user, leadId: string, subject: string, text: string): Promise<Res> => {
  await exigerFonctionActive("crm"); // module 13 R6 (fonction incluse, côté serveur)
  try {
    return await envoyerCourrielLead(leadId, subject, text);
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
});

/**
 * Planifie un texto ou un courriel au lead à une date et heure (heure de Québec, AAAA-MM-JJTHH:MM).
 * Jamais de prix ; texto entre 8 h et 20 h ; au plus 6 mois d'avance. Annulable tant qu'il n'est pas parti.
 */
export const planifierEnvoiLeadAction = action({ nom: "conversations.planifierEnvoi", roles: ["SUPERADMIN", "ADMIN", "OFFICE"] }, () => async (user, leadId: string, p: { canal: "SMS" | "COURRIEL"; objet?: string | null; texte: string; quand: string }): Promise<Res & { id?: string; quand?: string }> => {
  await exigerFonctionActive("crm");
  return planifierEnvoiLead(user, { canal: p.canal === "COURRIEL" ? "COURRIEL" : "SMS", leadId, objet: p.objet ?? null, texte: String(p.texte ?? ""), quand: new Date(lireDateHeureQuebec(String(p.quand ?? ""))) });
});

/** Annule un envoi planifié pas encore parti. */
export const annulerEnvoiPlanifieAction = action({ nom: "conversations.annulerEnvoiPlanifie", roles: ["SUPERADMIN", "ADMIN", "OFFICE"] }, () => async (user, jobId: string): Promise<Res> => annulerEnvoiPlanifie(user, jobId));
