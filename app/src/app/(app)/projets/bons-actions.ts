"use server";

/**
 * Bons de commande (lot 6, fiche L6-03) : actions de l'interface (onglet Achats de la fiche projet) et du pont MCP
 * (lib/mcp/pont/modules/bons_commande.ts). Logique dans lib/achats/bons.ts. AUCUN envoi au fournisseur : le bon se
 * télécharge / s'imprime (/projets/[id]/bons/[bonId]).
 *
 * Émettre (= approuver, le montant devient un coût engagé) : ADMIN seulement en attendant la décision D-L6-C (plafond
 * pour le chargé de projet ?) ; par le MCP, catégorie « argent » → approbation de l'admin. Annuler et lier une facture :
 * rôles des finances. Créer, modifier un brouillon et recevoir : rôles « projets » en écriture, sur un projet visible.
 */
import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { rolesPour } from "@/lib/securite/permissions";
import { exigerProjetVisible } from "@/lib/securite/acces-projet";
import { prismaOrg } from "@/lib/organisation/db";
import type { SessionUser } from "@/lib/session";
import { annulerBon, creerBon, emettreBon, lierFactureBon, modifierBon, recevoirBon, type ChampsBon } from "@/lib/achats/bons";

const ROLES = rolesPour("projets");

function rafraichir(projectId: string) {
  revalidatePath(`/projets/${projectId}`);
  revalidatePath(`/m/achats/${projectId}`);
}

/** Projet du bon, après contrôle de visibilité (null = introuvable). */
async function projetDuBon(user: SessionUser, id: string): Promise<string | null> {
  const { db } = await prismaOrg();
  const b = await db.purchaseOrder.findUnique({ where: { id: String(id ?? "") }, select: { projectId: true } });
  if (!b) return null;
  await exigerProjetVisible(user, b.projectId);
  return b.projectId;
}

const INTROUVABLE = { ok: false as const, error: "Bon de commande introuvable." };

/** Bon saisi à la main (BROUILLON) : fournisseur (catalogue ou texte), type, note, lignes { description, quantite, prixUnitaire }. */
export const creerBonManuel = action({ nom: "bons.creer", roles: ROLES }, () => async (user, projectId: string, champs: ChampsBon) => {
  await exigerProjetVisible(user, projectId);
  const r = await creerBon(user, projectId, champs ?? {});
  if (r.ok) rafraichir(projectId);
  return r;
});

export const modifierBonCommande = action({ nom: "bons.modifier", roles: ROLES }, () => async (user, id: string, champs: ChampsBon) => {
  const projectId = await projetDuBon(user, id);
  if (!projectId) return INTROUVABLE;
  const r = await modifierBon(user, id, champs ?? {});
  if (r.ok) rafraichir(projectId);
  return r;
});

export const emettreBonCommande = action({ nom: "bons.emettre", roles: ["ADMIN"] }, () => async (user, id: string) => {
  const projectId = await projetDuBon(user, id);
  if (!projectId) return INTROUVABLE;
  const r = await emettreBon(user, id);
  if (r.ok) rafraichir(projectId);
  return r;
});

/** Réception : « tout », ou quantités reçues (cumul) par ligne. */
export const recevoirBonCommande = action({ nom: "bons.recevoir", roles: ROLES }, () => async (user, id: string, recu: "tout" | { ligneId: string; quantiteRecue: number }[]) => {
  const projectId = await projetDuBon(user, id);
  if (!projectId) return INTROUVABLE;
  const r = await recevoirBon(user, id, recu === "tout" ? "tout" : Array.isArray(recu) ? recu.slice(0, 200) : []);
  if (r.ok) rafraichir(projectId);
  return r;
});

export const annulerBonCommande = action({ nom: "bons.annuler", roles: "finance" }, () => async (user, id: string) => {
  const projectId = await projetDuBon(user, id);
  if (!projectId) return INTROUVABLE;
  const r = await annulerBon(user, id);
  if (r.ok) rafraichir(projectId);
  return r;
});

/** Lie (ou délie) une facture fournisseur du projet au bon : l'engagé devient du réel. */
export const lierFactureBonCommande = action({ nom: "bons.lierFacture", roles: "finance" }, () => async (user, id: string, billId: string, delier: boolean = false) => {
  const projectId = await projetDuBon(user, id);
  if (!projectId) return INTROUVABLE;
  const r = await lierFactureBon(user, id, String(billId ?? ""), delier === true);
  if (r.ok) {
    rafraichir(projectId);
    revalidatePath("/comptabilite");
  }
  return r;
});
