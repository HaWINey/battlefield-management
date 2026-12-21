/**
 * L4-12 — « Demander des changements » sur la page publique de signature (route
 * api/public/soumission/[id]/[sig]/changements). Module SANS "use server" : l'appelant a vérifié le lien HMAC, la règle
 * `signable` et les limites.
 *
 * Effets (choix prudent tant que l'admin n'a pas tranché la question 6 : zone de texte libre seulement) :
 *  - lead : message ENTRANT canal `WEB` (le client a répondu : relances arrêtées comme pour une réponse), note au journal,
 *    tâche de suivi (UNE par lead : `creerTacheSuiviLead`, une 2e demande met à jour la même tâche), et passage à
 *    « Correction soumission » seulement depuis une étape qui n'est pas plus avancée (jamais de recul) ;
 *  - sans lead (client direct) : la tâche seulement (une ouverte par soumission, mise à jour par la 2e demande) ;
 *  - avis à l'équipe par `texterAdmin` (cloche + texto INTERNE) : numéro et nom, JAMAIS de prix ni le texte du client.
 */
import type { LeadStage } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId } from "@/lib/organisation/contexte";
import { recordAudit } from "@/lib/audit";
import { leadStageLabel } from "@/lib/labels";
import { creerTacheSuiviLead } from "@/lib/leads/tache-suivi";
import { texterAdmin, lienCrm } from "@/lib/notify-admin";
import { formatDateTime } from "@/lib/utils";
import { ignorerErreur } from "@/lib/journal";

/** Longueur maximale du texte du client. */
export const MAX_TEXTE_CHANGEMENTS = 1000;
/** Demandes permises par lien et par jour (fiche L4-12). */
export const MAX_DEMANDES_PAR_JOUR = 3;

/**
 * Étapes d'où le lead passe à « Correction soumission » : tout ce qui n'est pas plus avancé (Gagné, En cours, Fini),
 * ni Perdu (lead archivé : l'équipe décide avec la tâche), ni déjà en correction.
 */
export const ETAPES_VERS_CORRECTION: readonly LeadStage[] = [
  "NOUVEAU", "CONTACTE", "APPEL_SANS_REPONSE", "RDV_BOOKE", "SOUMISSION_A_FAIRE", "PROPOSITION_3D",
  "SOUMISSION", "EN_ATTENTE", "PAS_SUR", "PLUS_TARD", "A_RELANCER",
];

export function passeACorrection(stage: LeadStage): boolean {
  return ETAPES_VERS_CORRECTION.includes(stage);
}

export type DemandeLue = { ok: true; texte: string; rappel: boolean } | { ok: false; erreur: string };

/** Lit le corps JSON envoyé par la page : texte obligatoire (1 000 caractères max), case « qu'on m'appelle ». Code pur. */
export function lireDemande(body: unknown): DemandeLue {
  const b = (body && typeof body === "object" ? body : {}) as { texte?: unknown; rappel?: unknown };
  const texte = typeof b.texte === "string" ? b.texte.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim() : "";
  if (!texte) return { ok: false, erreur: "Écrivez ce que vous aimeriez changer." };
  if (texte.length > MAX_TEXTE_CHANGEMENTS) return { ok: false, erreur: `Votre message dépasse ${MAX_TEXTE_CHANGEMENTS} caractères : raccourcissez-le un peu.` };
  return { ok: true, texte, rappel: b.rappel === true };
}

/** Titre de la tâche (pictogramme des tâches de suivi : lib/leads/tache-suivi.ts). Un par soumission. */
export function titreTacheChangements(numero: string): string {
  return `⚠️ Changements demandés : ${numero}`;
}

/** Description de la tâche (texte brut, jamais interprété comme du HTML). */
export function descriptionTacheChangements(d: { texte: string; rappel: boolean; le: Date }): string {
  return [
    `Demande reçue le ${formatDateTime(d.le)} par la page de signature.`,
    d.rappel ? "Le client préfère qu'on l'appelle." : "",
    "La soumission reste signable : corriger puis renvoyer (le renvoi remet le lead à « Soumission envoyée »).",
    "",
    "Sa demande :",
    d.texte,
  ].filter((l, i) => l !== "" || i === 3).join("\n");
}

export interface QuotePourChangements {
  id: string;
  numero: string;
  leadId: string | null;
  clientId: string | null;
  /** Nom à montrer dans l'avis (client, sinon contact ou titre du lead). */
  nom: string;
}

export async function enregistrerDemandeChangements(
  q: QuotePourChangements,
  d: { texte: string; rappel: boolean },
  maintenant = new Date(),
): Promise<{ etapeChangee: boolean }> {
  const { db } = await prismaOrg();
  const orgId = await getOrgId();
  const titre = titreTacheChangements(q.numero);
  const description = descriptionTacheChangements({ ...d, le: maintenant });
  let etapeChangee = false;

  const lead = q.leadId ? await db.lead.findUnique({ where: { id: q.leadId }, select: { id: true, title: true, stage: true, assignedToId: true } }) : null;
  if (lead) {
    await db.leadMessage.create({
      data: { organizationId: orgId, leadId: lead.id, channel: "WEB", direction: "INBOUND", body: `Demande de changements (soumission ${q.numero})${d.rappel ? ", préfère être appelé" : ""} :\n${d.texte}` },
    });
    await db.activity.create({
      data: { organizationId: orgId, leadId: lead.id, type: "NOTE", contenu: `✏️ Changements demandés en ligne sur ${q.numero}${d.rappel ? " (préfère un appel)" : ""} : ${d.texte.slice(0, 300)}${d.texte.length > 300 ? "…" : ""}` },
    });
    await creerTacheSuiviLead({
      organizationId: orgId,
      titre,
      description,
      priorite: "HAUTE",
      statut: "A_FAIRE",
      echeance: maintenant,
      leadId: lead.id,
      ...(q.clientId ? { clientId: q.clientId } : {}),
      assignedToId: lead.assignedToId,
      ...(lead.assignedToId ? { assignations: { create: [{ userId: lead.assignedToId, organizationId: orgId }] } } : {}),
    });
    // Même chemin que le changement d'étape manuel (leads.moveLeadStage, sans session ici) : écriture conditionnelle sur
    // l'étape lue (jamais de recul si elle a changé entre-temps), effets de l'étape, journal d'audit ; l'historique des
    // étapes est écrit par le déclencheur en base. « Correction soumission » arrête les relances de soumission.
    if (passeACorrection(lead.stage)) {
      const r = await db.lead.updateMany({ where: { id: lead.id, stage: lead.stage }, data: { stage: "CORRECTION_SOUMISSION" } });
      if (r.count === 1) {
        etapeChangee = true;
        const { appliquerEtape } = await import("@/lib/leads/etapes");
        await appliquerEtape(lead, lead.stage, "CORRECTION_SOUMISSION", null, maintenant);
        await recordAudit({
          entityType: "LEAD",
          entityId: lead.id,
          action: "UPDATE",
          user: { id: null as unknown as string, name: "client (page de signature)" },
          summary: `Étape : ${leadStageLabel[lead.stage]} → ${leadStageLabel.CORRECTION_SOUMISSION} (changements demandés sur ${q.numero})`,
          changes: { stage: { from: leadStageLabel[lead.stage], to: leadStageLabel.CORRECTION_SOUMISSION } },
        });
      }
    }
  } else {
    // Client sans lead : une tâche ouverte par soumission (la 2e demande la met à jour).
    const ouverte = await db.todo.findFirst({ where: { titre, statut: { not: "FAIT" }, projectId: null, ...(q.clientId ? { clientId: q.clientId } : {}) }, select: { id: true } });
    if (ouverte) {
      await db.todo.update({ where: { id: ouverte.id }, data: { description, priorite: "HAUTE", echeance: maintenant } });
    } else {
      await db.todo.create({
        data: { organizationId: orgId, titre, description, priorite: "HAUTE", statut: "A_FAIRE", echeance: maintenant, ...(q.clientId ? { clientId: q.clientId } : {}) },
      });
    }
  }

  // Avis à l'équipe (cloche + texto INTERNE) : jamais de prix ni le texte du client (il est dans la tâche).
  await texterAdmin(
    `✏️ ${q.numero} : ${q.nom || "le client"} demande des changements à sa soumission${d.rappel ? " (préfère un appel)" : ""}. ${lienCrm(`/devis/${q.id}`)}`,
    { cle: `changements:${q.id}`, delaiMs: 30 * 60_000 },
  ).catch(ignorerErreur("soumission-changements:avis"));

  return { etapeChangee };
}
