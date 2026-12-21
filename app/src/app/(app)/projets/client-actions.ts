"use server";

/**
 * Lots 7.1 et 8.1 — avec le client et l'argent du projet.
 * - « suivi-client » : lien de la page de suivi du client (/suivi/<projet>/<sig>), photos « visibles au client », envoi du
 *   lien. L'envoi passe TOUJOURS par une demande d'approbation (`demanderEnvoiLienSuivi` ne fait rien partir) ;
 *   `envoyerLienSuiviClient` est l'envoi réel, exécuté à l'approbation (pont MCP, catégorie sortant).
 * - « versements » : factures préparées selon les versements de la soumission, en BROUILLON seulement (rien n'est
 *   comptabilisé ni envoyé ici). Rôles des finances.
 * Pilotage par Claude : lib/mcp/pont/modules/client_projet.ts.
 */
import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { rolesPour } from "@/lib/securite/permissions";
import { exigerProjetVisible } from "@/lib/securite/acces-projet";
import { recordAudit } from "@/lib/audit";
import { publicSuiviUrl } from "@/lib/public-link";
import { changerPhotoVisible, courrielLienSuivi, envoyerLienSuivi } from "@/lib/projects/suivi-client";
import { modifierRetenueProjet, planVersements, preparerFactureAvenant, preparerFactureRetenue, preparerFactureVersement } from "@/lib/projects/versements";

const ROLES = rolesPour("projets");
/** Action du pont exécutée à l'approbation (lib/mcp/pont/modules/client_projet.ts) : ne pas la renommer. */
const ACTION_ENVOI_LIEN = "suivi-client.envoyerLien";

// ── Suivi du client ─────────────────────────────────────────────────────────────────────────────────────────────

/** Lien de la page de suivi à donner au client (lecture). */
export const lienSuiviClient = action({ nom: "suivi-client.lien", roles: ROLES }, () => async (user, projectId: string) => {
  await exigerProjetVisible(user, projectId);
  return { ok: true as const, lien: publicSuiviUrl(String(projectId)) };
});

/** Coche / décoche « visible au client » sur une photo du projet (elle apparaît / disparaît de la page de suivi). */
export const photoVisibleClient = action({ nom: "suivi-client.photoVisible", roles: ROLES }, () => async (user, documentId: string, visible: boolean) => {
  const { prismaOrg } = await import("@/lib/organisation/db");
  const d = await (await prismaOrg()).db.document.findUnique({ where: { id: String(documentId) }, select: { projectId: true } });
  await exigerProjetVisible(user, d?.projectId);
  const r = await changerPhotoVisible(String(documentId), visible === true);
  if (!r.ok) return r;
  revalidatePath(`/projets/${r.projectId}`);
  return { ok: true as const, visible: visible === true };
});

/** Propose une photo au client pour son avis Google : « AVANT », « APRES », ou null pour la retirer. */
export const photoAvisClient = action({ nom: "suivi-client.photoAvis", roles: ROLES }, () => async (user, documentId: string, moment: "AVANT" | "APRES" | null) => {
  const { prismaOrg } = await import("@/lib/organisation/db");
  const { choisirPhotoAvis, estMomentAvis } = await import("@/lib/projects/avis");
  const d = await (await prismaOrg()).db.document.findUnique({ where: { id: String(documentId) }, select: { projectId: true } });
  await exigerProjetVisible(user, d?.projectId);
  const r = await choisirPhotoAvis(String(documentId), estMomentAvis(moment) ? moment : null);
  if (!r.ok) return r;
  revalidatePath(`/projets/${r.projectId}`);
  return { ok: true as const };
});

/** Crée la DEMANDE D'APPROBATION de l'envoi du lien de suivi au client. Rien ne part. */
export const demanderEnvoiLienSuivi = action({ nom: "suivi-client.demanderEnvoi", roles: ROLES }, () => async (user, projectId: string) => {
  await exigerProjetVisible(user, projectId);
  const c = await courrielLienSuivi(String(projectId));
  if (!c.ok) return c;
  if (!c.a) return { ok: false as const, error: "Le client n'a pas d'adresse courriel : ajoute-la à sa fiche, ou copie le lien." };
  const { mettreEnAttente, PREFIXE_APPROBATION } = await import("@/lib/ai/actions-en-attente");
  const d = await mettreEnAttente(`${PREFIXE_APPROBATION}${ACTION_ENVOI_LIEN}`, { projectId: String(projectId) }, { canal: "crm", userId: user.id, nom: user.name ?? user.email ?? "CRM" });
  await recordAudit({ entityType: "PROJECT", entityId: String(projectId), action: "UPDATE", user, summary: `Envoi du lien de suivi à ${c.a} demandé (approbation)` });
  revalidatePath(`/projets/${projectId}`);
  return { ok: true as const, id: d.action_id, message: "Demande créée : le courriel partira après l'approbation (Réglages → Approbations)." };
});

/** ENVOI RÉEL du courriel « lien de suivi » au client (sans montant). Exécutée à l'approbation seulement. */
export const envoyerLienSuiviClient = action({ nom: "suivi-client.envoyerLien", roles: ["ADMIN"] }, () => async (user, projectId: string) => {
  await exigerProjetVisible(user, projectId);
  const r = await envoyerLienSuivi(String(projectId));
  if (r.ok) await recordAudit({ entityType: "PROJECT", entityId: String(projectId), action: "UPDATE", user, summary: `Lien de suivi envoyé à ${r.a}` });
  return r;
});

// ── Versements ──────────────────────────────────────────────────────────────────────────────────────────────────

/** Plan des versements de la soumission acceptée du projet (lecture). */
export const planVersementsProjet = action({ nom: "versements.plan", roles: "finance" }, () => async (user, projectId: string) => {
  await exigerProjetVisible(user, projectId);
  const plan = await planVersements(String(projectId));
  if (!plan) return { ok: false as const, error: "Aucune soumission acceptée sur ce projet." };
  return { ok: true as const, ...plan };
});

/**
 * Prépare la facture client en BROUILLON d'un versement (ou retrouve celle déjà préparée) ; avec `changeOrderId`, celle d'un
 * avenant accepté facturé À PART (L6-07, `rang` ignoré). Ne comptabilise ni n'envoie rien.
 */
export const preparerFactureVersementAction = action({ nom: "versements.preparerFacture", roles: "finance" }, () => async (user, projectId: string, rang: number, changeOrderId: string | null = null) => {
  await exigerProjetVisible(user, projectId);
  const r = changeOrderId
    ? await preparerFactureAvenant(String(projectId), String(changeOrderId), user.id)
    : await preparerFactureVersement(String(projectId), Number(rang), user.id);
  if (!r.ok) return r;
  const quoi = changeOrderId ? "avenant facturé à part" : `versement ${rang}`;
  if (!r.existante) {
    await recordAudit({ entityType: "PROJECT", entityId: String(projectId), action: "UPDATE", user, summary: `Facture ${r.numero} préparée en brouillon (${quoi})` });
    revalidatePath("/comptabilite/factures");
  }
  revalidatePath(`/projets/${projectId}`);
  return { ok: true as const, id: r.id, numero: r.numero, existante: r.existante, message: r.existante ? `Facture déjà préparée : ${r.numero}.` : `Brouillon ${r.numero} créé : à relire et comptabiliser dans la comptabilité.` };
});

/** L6-07 — facture BROUILLON de libération de la retenue de garantie (à la réception, tous les versements facturés). */
export const libererRetenueAction = action({ nom: "versements.libererRetenue", roles: "finance" }, () => async (user, projectId: string, quoteId: string | null = null) => {
  await exigerProjetVisible(user, projectId);
  const r = await preparerFactureRetenue(String(projectId), quoteId ? String(quoteId) : null, user.id);
  if (!r.ok) return r;
  if (!r.existante) {
    await recordAudit({ entityType: "PROJECT", entityId: String(projectId), action: "UPDATE", user, summary: `Facture ${r.numero} préparée en brouillon (libération de la retenue de garantie)` });
    revalidatePath("/comptabilite/factures");
  }
  revalidatePath(`/projets/${projectId}`);
  return { ok: true as const, id: r.id, numero: r.numero, existante: r.existante, message: r.existante ? `Facture déjà préparée : ${r.numero}.` : `Brouillon ${r.numero} créé : à relire et comptabiliser dans la comptabilité.` };
});

/** L6-07 — retenue de garantie du projet (0 à 20 %, défaut 0). Figée dès la 1re facture de versement. */
export const retenueProjetAction = action({ nom: "versements.retenue", roles: "finance" }, () => async (user, projectId: string, pct: number) => {
  await exigerProjetVisible(user, projectId);
  const r = await modifierRetenueProjet(String(projectId), Number(pct));
  if (!r.ok) return r;
  if (r.avant !== r.retenuePct) await recordAudit({ entityType: "PROJECT", entityId: String(projectId), action: "UPDATE", user, summary: `Retenue de garantie : ${r.avant} % → ${r.retenuePct} %` });
  revalidatePath(`/projets/${projectId}`);
  return { ok: true as const, retenuePct: r.retenuePct, message: r.retenuePct > 0 ? `Retenue de garantie de ${r.retenuePct} % sur chaque versement.` : "Aucune retenue de garantie." };
});
