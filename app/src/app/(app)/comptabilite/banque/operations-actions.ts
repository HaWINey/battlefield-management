"use server";

/**
 * Plan 20 phase 2c — virements et paiements dans le portail bancaire, TOUJOURS approuvés par l'admin :
 *  1. demanderOperationBancaire (écran du CRM) ou l'outil MCP → demande dans /reglages/approbations, rien n'est fait ;
 *  2. l'admin approuve → executerOperationBancaire tourne avec les arguments enregistrés : il vérifie qu'une approbation de
 *     l'admin vient d'être donnée pour EXACTEMENT ces arguments, puis le poste local exécute (une seule fois par approbation),
 *     depuis le compte d'opérations (lib/banque/numero-compte-portail), vers un bénéficiaire déjà inscrit ;
 *  3. facture fournisseur liée (billId) → paiement PAY- comptabilisé (recordPaymentEmis) sur le compte 1000.
 * Responsable des finances de Exemple (l'administrateur désigné) seulement.
 */
import { revalidatePath } from "next/cache";
import { Prisma } from "@prisma/client";
import { action } from "@/server/action";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { estResponsableFinances, MESSAGE_FINANCES_PRIVEES } from "@/lib/finances-privees/verrou";
import { mettreEnAttente } from "@/lib/ai/actions-en-attente";
import { executerOperationPosteLocal, lireBeneficiaires, OUTIL_OPERATION, type Beneficiaires, type OperationBancaire } from "@/lib/compta-chrome/client";
import { recordPaymentEmis } from "../actions";
import type { SessionUser } from "@/lib/session";

/** Cartes de crédit de l'entreprise permises comme destination d'un virement (ex. « VISA_1234,VISA_5678 »). */
const ciblesVirement = (): string[] => (process.env.BANQUE_VIREMENT_CIBLES ?? "").split(",").map((x) => x.trim()).filter(Boolean);

const FENETRE_APPROBATION_MS = 10 * 60_000;
const DUREE_CACHE_MS = 30 * 60_000;
let cache: { le: number; b: Beneficiaires } | null = null;

export interface DemandeOperation extends OperationBancaire {
  /** Facture fournisseur (FF-) payée par cette opération : paiement comptabilisé après la confirmation de la banque. */
  billId?: string | null;
}

/** Copie propre et bornée des champs d'une demande (rien d'autre n'est accepté ni enregistré). */
function nettoyer(d: DemandeOperation): DemandeOperation | string {
  const type = d?.type;
  if (type !== "interac" && type !== "facture" && type !== "virement") return "Type d'opération inconnu (interac, facture ou virement).";
  const montant = Math.round(Number(d.montant) * 100) / 100;
  if (!Number.isFinite(montant) || montant <= 0) return "Montant invalide.";
  const t = (v: unknown, n: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, n) : undefined);
  const op: DemandeOperation = { type, montant };
  if (type === "interac") { op.destinataire = t(d.destinataire, 80); if (!op.destinataire) return "Destinataire Interac requis."; }
  if (type === "facture") { op.fournisseur = t(d.fournisseur, 120); op.reference = t(d.reference, 40); if (!op.fournisseur) return "Fournisseur requis."; }
  if (type === "virement") { op.vers = t(d.vers, 20); if (!op.vers || !ciblesVirement().includes(op.vers)) return `Virement permis seulement vers une carte de l'entreprise (BANQUE_VIREMENT_CIBLES : ${ciblesVirement().join(", ") || "aucune"}).`; }
  op.message = t(d.message, 400); op.note = t(d.note, 400);
  if (type === "interac") { op.question = t(d.question, 120); op.reponse = t(d.reponse, 60); }
  op.billId = t(d.billId, 40) ?? null;
  for (const k of Object.keys(op) as (keyof DemandeOperation)[]) if (op[k] === undefined) delete op[k];
  return op;
}

function refus(user: SessionUser) {
  return estResponsableFinances(user) ? null : MESSAGE_FINANCES_PRIVEES;
}

/** Bénéficiaires déjà inscrits dans le portail bancaire (lecture ; gardés 30 min). */
export const beneficiairesBancaires = action({ nom: "comptabilite.beneficiairesBancaires", roles: "finance" }, () => async (user, rafraichir: boolean = false) => {
  const r = refus(user);
  if (r) return { ok: false as const, error: r };
  if (!rafraichir && cache && Date.now() - cache.le < DUREE_CACHE_MS) return cache.b;
  const b = await lireBeneficiaires();
  if (b.ok) cache = { le: Date.now(), b: b as Beneficiaires };
  return b;
});

/** Demande d'opération faite dans l'écran du CRM : crée la demande d'approbation. N'exécute RIEN. */
export const demanderOperationBancaire = action({ nom: "comptabilite.demanderOperationBancaire", roles: "finance" }, () => async (user, demande: DemandeOperation) => {
  const r = refus(user);
  if (r) return { ok: false, error: r };
  const op = nettoyer(demande);
  if (typeof op === "string") return { ok: false, error: op };
  if (op.billId) {
    const db = prismaPourOrg(prisma, await getOrgId());
    const bill = await db.bill.findUnique({ where: { id: op.billId }, select: { statut: true } });
    if (!bill || bill.statut === "ANNULEE" || bill.statut === "BROUILLON") return { ok: false, error: "Facture fournisseur introuvable, en brouillon ou annulée." };
  }
  const a = await mettreEnAttente(OUTIL_OPERATION, op as unknown as Record<string, unknown>, { canal: "crm", userId: user.id, nom: user.name ?? user.email ?? "L'admin" });
  revalidatePath("/comptabilite/banque/payer");
  return { ok: true, id: a.action_id };
});

/**
 * Exécution — appelée par l'approbation de l'admin (deciderAction) avec les arguments enregistrés. Refusée si aucune
 * approbation de l'admin pour exactement ces arguments ne vient d'être donnée (appel direct, agent, rejeu).
 */
export const executerOperationBancaire = action({ nom: "comptabilite.executerOperationBancaire", roles: "finance" }, () => async (user, demande: DemandeOperation) => {
  const r = refus(user);
  if (r) return { ok: false, error: r };
  const op = nettoyer(demande);
  if (typeof op === "string") return { ok: false, error: op };
  const organizationId = await getOrgId();
  const db = prismaPourOrg(prisma, organizationId);
  const recentes = await db.actionEnAttente.findMany({
    where: { outil: OUTIL_OPERATION, statut: "APPROUVEE", decideeParId: user.id, decideeLe: { gte: new Date(Date.now() - FENETRE_APPROBATION_MS) }, resultat: { equals: Prisma.DbNull } },
    orderBy: { decideeLe: "desc" },
  });
  const memes = (a: unknown) => JSON.stringify(nettoyer(a as DemandeOperation)) === JSON.stringify(op);
  const approbation = recentes.find((a) => memes(a.arguments));
  if (!approbation) return { ok: false, error: "Opération bancaire refusée : elle doit d'abord être approuvée par l'admin dans Approbations (rien n'est fait)." };

  const { billId, ...pourBanque } = op;
  const res = await executerOperationPosteLocal(approbation.id, pourBanque);
  if (!res.ok) return { ok: false, error: res.error ?? "Échec de l'opération dans le portail bancaire.", revision: "revision" in res ? res.revision : undefined };

  let paiement: string | null = null;
  if (billId) {
    const gl = await db.account.findFirst({ where: { numero: "1000" }, select: { id: true } });
    const p = gl ? await recordPaymentEmis(billId, op.montant, gl.id) : { ok: false, error: "Compte 1000 introuvable." };
    paiement = p.ok ? (p.id ?? "ok") : `non comptabilisé : ${p.error}`;
  }
  revalidatePath("/comptabilite/banque/payer");
  return { ok: true, confirmation: res.confirmation ?? null, resume: res.resume, paiement };
});
