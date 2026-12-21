/**
 * File d'approbation des outils MCP sensibles (lib/ai/tool-policy.ts).
 *
 *  - mettreEnAttente : appelé par le serveur MCP à la place de l'outil → ActionEnAttente + texto à l'admin.
 *    N'exécute JAMAIS l'outil. Panne de la base = erreur renvoyée à l'agent (rien n'est exécuté).
 *  - deciderAction : appelé UNIQUEMENT par l'action serveur de securite/approbations/actions.ts (onglet /reglages/approbations) (SUPERADMIN).
 *    Approuver = réservation atomique (EN_ATTENTE → APPROUVEE, une seule fois) puis exécution de l'outil
 *    avec les arguments enregistrés ; la confirmation (confirme=true) vient de l'humain, pas du modèle.
 */
import { Prisma } from "@prisma/client";
import { prismaOrg } from "@/lib/organisation/db";
import { journal } from "@/lib/journal";
import { texterAdminSeulement } from "@/lib/notify-admin";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import { EXPIRATION_LIBELLE, EXPIRATION_MS, argumentsEnregistres, besoinApprobation } from "@/lib/ai/tool-policy";
import { urlApp } from "@/lib/config/url-app";

export interface Demandeur {
  /** « crm » : demande faite par l'admin dans l'écran du CRM (opération bancaire, plan 20 phase 2c) ; « api » : API publique /api/v1 (clé). */
  canal: "mcp-oauth" | "mcp-jeton" | "crm" | "api";
  userId?: string | null;
  nom: string;
}

export interface ReponseEnAttente {
  en_attente: true;
  action_id: string;
  outil: string;
  message: string;
}

export const MESSAGE_EN_ATTENTE =
  "Action en attente d'approbation de l'admin : rien n'a été exécuté. L'admin a été avisé et décidera lui-même dans le CRM (Approbations IA) ; sans décision, la demande expire après 12 h (la refaire au besoin). Ne pas rappeler l'outil ni insister ; dire à l'utilisateur que la demande attend l'approbation de l'admin.";

/** Organisation non opératrice : un administrateur de l'entreprise décide (aucune mention de l'admin, aucun texto à l'admin). */
export const MESSAGE_EN_ATTENTE_ENTREPRISE =
  "Action en attente d'approbation : rien n'a été exécuté. Un administrateur de l'entreprise décidera lui-même dans le CRM (Approbations IA) ; sans décision, la demande expire après 12 h. Ne pas rappeler l'outil ni insister ; dire à l'utilisateur que la demande attend l'approbation d'un administrateur.";

/** Préfixe des demandes du pont MCP : « action:<nom de l'action du catalogue> ». */
export const PREFIXE_APPROBATION = "action:";

/**
 * Outil soumis à approbation : liste NEEDS_APPROVAL, ou action du pont (plan 18) de catégorie sortant / argent /
 * suppression (catalogue lu à la demande : ce module reste léger pour ses autres importateurs).
 */
export async function soumisAApprobation(outil: string): Promise<boolean> {
  if (besoinApprobation(outil)) return true;
  if (!outil.startsWith(PREFIXE_APPROBATION)) return false;
  const { trouverAction, estSensible } = await import("@/lib/mcp/pont/executer");
  const a = await trouverAction(outil.slice(PREFIXE_APPROBATION.length));
  return !!a && estSensible(a);
}

/** Crée la demande et avise l'admin (organisation opératrice seulement). Ne lance l'outil en AUCUN cas. */
export async function mettreEnAttente(outil: string, args: Record<string, unknown>, qui: Demandeur): Promise<ReponseEnAttente> {
  if (!(await soumisAApprobation(outil))) throw new Error(`${outil} n'est pas un outil soumis à approbation.`);
  const { db, orgId } = await prismaOrg();
  const a = await db.actionEnAttente.create({
    data: {
      organizationId: orgId,
      outil,
      arguments: argumentsEnregistres(args) as Prisma.InputJsonValue,
      canal: qui.canal,
      creeeParId: qui.userId ?? null,
      creeeParNom: qui.nom.slice(0, 120),
    },
    select: { id: true },
  });
  journal.info(`[approbations] demande ${a.id} : ${outil} (${qui.canal}, ${qui.nom})`);
  if (orgId !== ORG_OPERATEUR_ID) return { en_attente: true, action_id: a.id, outil, message: MESSAGE_EN_ATTENTE_ENTREPRISE };
  // Avis au mieux : la demande existe même si le texto échoue (elle est visible dans le CRM).
  const url = `${urlApp()}/reglages/approbations`;
  const resume = await (async () => {
    const { decrireDemande, resumeCourt } = await import("@/lib/ai/description-demande");
    return resumeCourt(await decrireDemande(db, outil, args));
  })().catch(() => outil);
  await texterAdminSeulement(`🛡️ À approuver : ${resume.slice(0, 160)} (demandée par ${qui.nom.slice(0, 60)}). Expire dans ${EXPIRATION_LIBELLE}. Rien n'est fait sans toi : ${url}`).catch((e) =>
    journal.warn("[approbations] texto à l'admin:", (e as Error).message),
  );
  return { en_attente: true, action_id: a.id, outil, message: MESSAGE_EN_ATTENTE };
}

/**
 * Passe à EXPIREE les demandes non décidées depuis plus de 12 h (appelé à l'ouverture de la page des approbations ;
 * deciderAction refuse aussi d'exécuter une demande échue). Rien n'est exécuté. Retourne le nombre de demandes expirées.
 */
export async function expirerDemandesEchues(maintenant = new Date()): Promise<number> {
  const { db } = await prismaOrg();
  const n = await db.actionEnAttente.updateMany({
    where: { statut: "EN_ATTENTE", createdAt: { lt: new Date(maintenant.getTime() - EXPIRATION_MS) } },
    data: { statut: "EXPIREE", decideeLe: maintenant, decideeParNom: `Expirée sans décision (${EXPIRATION_LIBELLE})` },
  });
  if (n.count) journal.info(`[approbations] ${n.count} demande(s) expirée(s) après ${EXPIRATION_LIBELLE}`);
  return n.count;
}

export type Decision = "APPROUVER" | "REFUSER";

export interface Decideur {
  id: string;
  nom: string;
}

export type ResultatDecision = { ok: true; statut: "APPROUVEE" | "REFUSEE" | "ECHOUEE" | "EXPIREE"; resultat?: unknown; erreur?: string } | { ok: false; error: string };

/** Exécution réelle d'un outil (injectable pour les tests). */
export type ExecuteurOutil = (outil: string, args: Record<string, unknown>) => Promise<unknown>;

async function executerOutilReel(outil: string, args: Record<string, unknown>): Promise<unknown> {
  // Pont MCP (plan 18) : « action:<nom> » = action du CRM, exécutée avec la session RÉELLE de l'approbateur.
  if (outil.startsWith(PREFIXE_APPROBATION)) {
    const { trouverAction, executerAction } = await import("@/lib/mcp/pont/executer");
    const a = await trouverAction(outil.slice(PREFIXE_APPROBATION.length));
    if (!a) throw new Error(`Action inconnue : ${outil}`);
    const { confirme: _c, ...reste } = args;
    return executerAction(a, reste);
  }
  const { MCP_TOOLS_BY_NAME } = await import("@/lib/mcp/tools");
  const tool = MCP_TOOLS_BY_NAME.get(outil);
  if (!tool) throw new Error(`Outil inconnu : ${outil}`);
  // Module 13 R6 : la fonction de l'outil doit toujours être incluse au moment de l'exécution.
  const { outilInclus, outilPermisPour } = await import("@/lib/mcp/serveur");
  const { getOrgId } = await import("@/lib/organisation/contexte");
  const { FonctionNonIncluse } = await import("@/lib/acces/droits");
  const orgId = await getOrgId();
  if (!(await outilInclus(outil, orgId))) throw new FonctionNonIncluse(outil);
  // Outil de l'opératrice (ou Postiz sans espace configuré, lot I2) : jamais exécuté pour une autre organisation.
  if (!(await outilPermisPour(outil, orgId))) throw new Error(`Outil inconnu : ${outil}`);
  return tool.handler(args);
}

/**
 * Décision de l'admin. NE PAS appeler depuis un chemin MCP : réservé à l'action serveur SUPERADMIN.
 * `maintenant` et `executer` injectables pour les tests.
 */
export async function deciderAction(id: string, decision: Decision, par: Decideur, executer: ExecuteurOutil = executerOutilReel, maintenant = new Date()): Promise<ResultatDecision> {
  const { db } = await prismaOrg();
  const a = await db.actionEnAttente.findUnique({ where: { id } });
  if (!a) return { ok: false, error: "Demande introuvable." };
  if (a.statut !== "EN_ATTENTE") return { ok: false, error: `Demande déjà traitée (${a.statut}).` };
  const base = { decideeParId: par.id, decideeParNom: par.nom, decideeLe: maintenant };

  if (decision === "REFUSER") {
    const n = await db.actionEnAttente.updateMany({ where: { id, statut: "EN_ATTENTE" }, data: { statut: "REFUSEE", ...base } });
    return n.count ? { ok: true, statut: "REFUSEE" } : { ok: false, error: "Demande déjà traitée." };
  }

  if (maintenant.getTime() - a.createdAt.getTime() > EXPIRATION_MS) {
    await db.actionEnAttente.updateMany({ where: { id, statut: "EN_ATTENTE" }, data: { statut: "EXPIREE", ...base } });
    return { ok: true, statut: "EXPIREE", erreur: `Demande de plus de ${EXPIRATION_LIBELLE} : expirée, rien n'est exécuté. Refaire la demande.` };
  }
  if (!(await soumisAApprobation(a.outil))) return { ok: false, error: `Outil ${a.outil} hors de la liste d'approbation : refusé.` };

  // Réservation atomique : deux clics (ou deux onglets) n'exécutent jamais l'outil deux fois.
  const n = await db.actionEnAttente.updateMany({ where: { id, statut: "EN_ATTENTE" }, data: { statut: "APPROUVEE", ...base } });
  if (!n.count) return { ok: false, error: "Demande déjà traitée." };

  const args = { ...((a.arguments ?? {}) as Record<string, unknown>), confirme: true }; // la confirmation = cette approbation humaine
  try {
    const resultat = await executer(a.outil, args);
    const erreurOutil = resultat && typeof resultat === "object" && "error" in resultat ? String((resultat as { error: unknown }).error) : null;
    await db.actionEnAttente.update({
      where: { id },
      data: { statut: erreurOutil ? "ECHOUEE" : "APPROUVEE", resultat: JSON.parse(JSON.stringify(resultat ?? null)) as Prisma.InputJsonValue, erreur: erreurOutil },
    });
    journal.info(`[approbations] ${id} ${a.outil} approuvée par ${par.nom}${erreurOutil ? ` — l'outil a refusé : ${erreurOutil}` : ""}`);
    return erreurOutil ? { ok: true, statut: "ECHOUEE", erreur: erreurOutil, resultat } : { ok: true, statut: "APPROUVEE", resultat };
  } catch (e) {
    const erreur = (e as Error).message.slice(0, 500);
    await db.actionEnAttente.update({ where: { id }, data: { statut: "ECHOUEE", erreur } });
    journal.error(`[approbations] ${id} ${a.outil} : échec à l'exécution :`, erreur);
    return { ok: true, statut: "ECHOUEE", erreur };
  }
}
