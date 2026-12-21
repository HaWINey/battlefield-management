"use server";

/**
 * Lot 6 « sur le chantier » (lib/projects/terrain.ts) : rapport de fin de journée, déficiences, imprévu → avenant.
 * Le terrain (FIELD, CHARGE_PROJET sur ses projets) écrit un rapport, ajoute / coche une déficience et signale un imprévu ;
 * le bureau chiffre et suit les avenants (rôles des finances). ⚠ Passer un avenant à ENVOYE à la main n'envoie RIEN au
 * client (suivi interne). Envoi pour signature en ligne (lib/projects/avenant-client.ts) : `demanderEnvoiAvenant` crée la
 * demande d'approbation, `envoyerAvenantClient` est l'envoi réel exécuté à l'approbation (pont MCP, catégorie sortant).
 * Aucun prix dans un message du canal de chantier, un courriel ni un texto.
 */
import type { ChangeOrderStatus } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { canEditFinance, isOfficeOrAbove } from "@/lib/session";
import { exigerProjetVisible } from "@/lib/securite/acces-projet";
import { AccesRefuse, can } from "@/lib/securite/permissions";
import { recordAudit } from "@/lib/audit";
import {
  ajouterDeficience,
  changerStatutAvenant,
  chiffrerAvenant,
  cocherDeficience,
  enregistrerRapport,
  projetDAvenant,
  projetDeDeficience,
  repousserFinProjet,
  signalerImprevu,
  supprimerDeficience,
  type ChampsImprevu,
  type ChampsRapport,
} from "@/lib/projects/terrain";

/** Action du pont exécutée à l'approbation (lib/mcp/pont/modules/terrain_projet.ts) : ne pas la renommer. */
const ACTION_ENVOI_AVENANT = "terrain-projet.avenantEnvoyer";

const STATUTS: ChangeOrderStatus[] = ["BROUILLON", "ENVOYE", "ACCEPTE", "REFUSE"];

/** Le terrain : tout rôle qui lit les projets (jamais un compte du portail) ET le projet visible (chargé de projet : les siens). */
async function exigerTerrain(user: { id: string; role: Parameters<typeof can>[0]["role"] }, projectId: string | null | undefined) {
  if (!can(user, "lire", "projets") || !projectId) throw new AccesRefuse();
  await exigerProjetVisible(user, projectId);
}

function rafraichir(projectId: string) {
  revalidatePath(`/projets/${projectId}`);
  revalidatePath(`/m/rapport/${projectId}`);
  revalidatePath(`/m/deficiences/${projectId}`);
}

/** Rapport de fin de journée (un par projet, par personne et par jour : rouvrir = modifier) ; résumé au canal ; blocage = alerte. */
export const enregistrerRapportJour = action({ nom: "terrain-projet.rapport", roles: "connecte" }, () => async (user, projectId: string, champs: ChampsRapport) => {
  await exigerTerrain(user, projectId);
  const r = await enregistrerRapport(user, projectId, champs ?? { fait: "" });
  if (r.ok) rafraichir(projectId);
  return r;
});

export const ajouterDeficienceProjet = action({ nom: "terrain-projet.deficienceAjouter", roles: "connecte" }, () => async (user, projectId: string, champs: { description: string; note?: string | null; photoDocumentId?: string | null; assignedToId?: string | null }) => {
  await exigerTerrain(user, projectId);
  const r = await ajouterDeficience(user, projectId, champs ?? { description: "" });
  if (r.ok) rafraichir(projectId);
  return r;
});

/** Coche (fait = true) ou rouvre une déficience. La dernière cochée → « prêt pour l'inspection finale » dans le canal. */
export const cocherDeficienceProjet = action({ nom: "terrain-projet.deficienceCocher", roles: "connecte" }, () => async (user, id: string, fait: boolean) => {
  const d = await projetDeDeficience(String(id));
  if (!d) return { ok: false as const, error: "Déficience introuvable." };
  await exigerTerrain(user, d.projectId);
  const r = await cocherDeficience(user, String(id), fait === true);
  if (r.ok) rafraichir(d.projectId);
  return r;
});

/** Supprime une déficience : le bureau, ou la personne qui l'a notée. */
export const supprimerDeficienceProjet = action({ nom: "terrain-projet.deficienceSupprimer", roles: "connecte" }, () => async (user, id: string) => {
  const d = await projetDeDeficience(String(id));
  if (!d) return { ok: false as const, error: "Déficience introuvable." };
  await exigerTerrain(user, d.projectId);
  if (!isOfficeOrAbove(user.role) && d.creeParId !== user.id) throw new AccesRefuse("Seul le bureau ou la personne qui l'a notée peut supprimer cette déficience.");
  const r = await supprimerDeficience(String(id));
  if (r.ok) rafraichir(r.projectId);
  return r;
});

/** Imprévu → avenant BROUILLON + tâche « Chiffrer et faire approuver » au responsable + message au canal. Montant : finances seulement. */
export const signalerImprevuProjet = action({ nom: "terrain-projet.imprevu", roles: "connecte" }, () => async (user, projectId: string, champs: ChampsImprevu) => {
  await exigerTerrain(user, projectId);
  const r = await signalerImprevu(user, projectId, champs ?? { description: "" }, { peutChiffrer: canEditFinance(user.role) });
  if (r.ok) {
    await recordAudit({ entityType: "PROJECT", entityId: projectId, action: "UPDATE", user, summary: `Imprévu signalé : avenant ${r.numero} (brouillon)` });
    rafraichir(projectId);
    revalidatePath("/taches");
  }
  return r;
});

/** Statut d'un avenant (BROUILLON → ENVOYE → ACCEPTE / REFUSE). Suivi interne : rien n'est envoyé au client. */
export const changerStatutAvenantProjet = action({ nom: "terrain-projet.avenantStatut", roles: "finance" }, () => async (user, id: string, statut: ChangeOrderStatus, montant: number | null = null) => {
  if (!STATUTS.includes(statut)) return { ok: false as const, error: "Statut invalide." };
  const projectId = await projetDAvenant(String(id));
  if (!projectId) return { ok: false as const, error: "Avenant introuvable." };
  await exigerProjetVisible(user, projectId);
  const r = await changerStatutAvenant(String(id), statut, { montant });
  if (r.ok) {
    await recordAudit({ entityType: "PROJECT", entityId: projectId, action: "UPDATE", user, summary: `Avenant passé à ${statut}` });
    rafraichir(projectId);
  }
  return r;
});

/** Chiffre un avenant (montant AVANT TAXES, description corrigée facultative). */
export const chiffrerAvenantProjet = action({ nom: "terrain-projet.avenantChiffrer", roles: "finance" }, () => async (user, id: string, montant: number, description: string | null = null) => {
  const projectId = await projetDAvenant(String(id));
  if (!projectId) return { ok: false as const, error: "Avenant introuvable." };
  await exigerProjetVisible(user, projectId);
  const r = await chiffrerAvenant(String(id), { montant: Number(montant), description });
  if (r.ok) {
    await recordAudit({ entityType: "PROJECT", entityId: projectId, action: "UPDATE", user, summary: "Avenant chiffré" });
    rafraichir(projectId);
  }
  return r;
});

/** Repousse la fin du projet de l'impact d'un avenant accepté (jours ouvrables), une seule fois. Proposé, jamais automatique. */
export const repousserFinAvenant = action({ nom: "terrain-projet.avenantRepousserFin", roles: ["ADMIN", "OFFICE"] }, () => async (user, id: string) => {
  const projectId = await projetDAvenant(String(id));
  if (!projectId) return { ok: false as const, error: "Avenant introuvable." };
  await exigerProjetVisible(user, projectId);
  const r = await repousserFinProjet(String(id));
  if (r.ok) {
    await recordAudit({ entityType: "PROJECT", entityId: projectId, action: "UPDATE", user, summary: `Fin du projet repoussée (avenant) : ${r.ancienneFin ?? "—"} → ${r.nouvelleFin}` });
    rafraichir(projectId);
    revalidatePath("/projets");
  }
  return r;
});

/** Crée la DEMANDE D'APPROBATION de l'envoi d'un avenant au client pour signature en ligne. Rien ne part. */
export const demanderEnvoiAvenant = action({ nom: "terrain-projet.avenantDemanderEnvoi", roles: "finance" }, () => async (user, id: string) => {
  const projectId = await projetDAvenant(String(id));
  if (!projectId) return { ok: false as const, error: "Avenant introuvable." };
  await exigerProjetVisible(user, projectId);
  const { courrielAvenant } = await import("@/lib/projects/avenant-client");
  const c = await courrielAvenant(String(id));
  if (!c.ok) return c;
  if (!c.a) return { ok: false as const, error: "Le client n'a pas d'adresse courriel : ajoute-la à sa fiche." };
  const { mettreEnAttente, PREFIXE_APPROBATION } = await import("@/lib/ai/actions-en-attente");
  const d = await mettreEnAttente(`${PREFIXE_APPROBATION}${ACTION_ENVOI_AVENANT}`, { id: String(id) }, { canal: "crm", userId: user.id, nom: user.name ?? user.email ?? "CRM" });
  await recordAudit({ entityType: "PROJECT", entityId: projectId, action: "UPDATE", user, summary: `Envoi de l'avenant ${c.numero} à ${c.a} demandé (approbation)` });
  rafraichir(projectId);
  return { ok: true as const, id: d.action_id, message: "Demande créée : le courriel partira après l'approbation (Réglages → Approbations)." };
});

/**
 * L6-06 — présente un avenant chiffré au client SUR PLACE (le téléphone de l'équipe lui est tendu) : ENVOYE, rien n'est
 * envoyé (ni courriel ni texto). Rôles des finances seulement (le terrain ne voit pas les montants). `sansFrais` : seul
 * moyen de présenter un avenant à 0 $. Le client signe ensuite sur /m/avenant/<id>.
 */
export const presenterAvenantSurPlaceProjet = action({ nom: "terrain-projet.avenantPresenterSurPlace", roles: "finance" }, () => async (user, id: string, sansFrais: boolean = false) => {
  const projectId = await projetDAvenant(String(id));
  if (!projectId) return { ok: false as const, error: "Avenant introuvable." };
  await exigerProjetVisible(user, projectId);
  const { presenterAvenantSurPlace } = await import("@/lib/projects/avenant-client");
  const r = await presenterAvenantSurPlace(String(id), { parNom: user.name ?? user.email ?? "l'équipe", sansFrais: sansFrais === true });
  if (!r.ok) return r;
  await recordAudit({ entityType: "PROJECT", entityId: projectId, action: "UPDATE", user, summary: `Avenant ${r.numero} présenté au client pour signature sur place` });
  rafraichir(projectId);
  revalidatePath(`/m/avenant/${String(id)}`);
  return { ok: true as const, numero: r.numero, url: `/m/avenant/${String(id)}` };
});

/** ENVOI RÉEL de l'avenant au client (courriel sans montant, lien de la page de suivi où il signe). Exécutée à l'approbation seulement. */
export const envoyerAvenantClient = action({ nom: "terrain-projet.avenantEnvoyer", roles: ["ADMIN"] }, () => async (user, id: string) => {
  const projectId = await projetDAvenant(String(id));
  if (!projectId) return { ok: false as const, error: "Avenant introuvable." };
  await exigerProjetVisible(user, projectId);
  const { envoyerAvenant } = await import("@/lib/projects/avenant-client");
  const r = await envoyerAvenant(String(id));
  if (r.ok) {
    await recordAudit({ entityType: "PROJECT", entityId: projectId, action: "UPDATE", user, summary: `Avenant ${r.numero} envoyé à ${r.a} pour signature` });
    rafraichir(projectId);
  }
  return r;
});
