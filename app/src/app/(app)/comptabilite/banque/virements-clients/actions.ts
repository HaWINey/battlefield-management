"use server";

/**
 * Virements clients (lib/banque/virements-clients.ts) : virements entrants associés aux clients et aux sommes attendues.
 * Chez Exemple : l'administrateur désigné seulement (peutVoirBanqueDe), comme les autres actions de la banque. Seul « payeParProjet »
 * (totaux d'un projet, aucune transaction bancaire) est ouvert aux rôles des finances.
 * Rien n'est écrit en comptabilité sans clic : « Encaisser » enregistre paiement(s) + écriture(s) explicitement (tout ou rien).
 */
import { revalidatePath } from "next/cache";
import { action } from "@/server/action";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { peutVoirBanqueDe, MESSAGE_FINANCES_PRIVEES } from "@/lib/finances-privees/verrou";
import {
  CHEMIN_PAGE, confirmerVirement as confirmerCoeur, ecarterVirement as ecarterCoeur, lierAuPaiement, listeVirements,
  noterConfirmation, passerVirementsClients, preparerEncaissement,
} from "@/lib/banque/virements-clients";
import { payeParProjet } from "@/lib/banque/paye-projet";
import type { SessionUser } from "@/lib/session";

async function contexte(user: SessionUser) {
  if (!peutVoirBanqueDe(user)) return { refus: MESSAGE_FINANCES_PRIVEES } as const;
  const organizationId = await getOrgId();
  return { db: prismaPourOrg(prisma, organizationId), organizationId } as const;
}

const rafraichir = () => {
  revalidatePath(CHEMIN_PAGE);
  revalidatePath("/comptabilite/banque");
};

const ids = (v: unknown): string[] | undefined => {
  const l = Array.isArray(v) ? v.map((x) => String(x ?? "").trim()).filter(Boolean) : typeof v === "string" && v.trim() ? [v.trim()] : [];
  return l.length ? l : undefined;
};

/** Virements entrants récents avec le client et la somme proposés, et ce que les clients doivent (lecture). */
export const propositionsVirements = action({ nom: "virements-clients.propositions", roles: "finance" }, () => async (user) => {
  const c = await contexte(user);
  if ("refus" in c) return { ok: false as const, error: c.refus };
  const r = await listeVirements(c.db);
  return { ok: true as const, ...r };
});

/** Relance l'analyse tout de suite (même passage que la tâche des 2 heures, sans texto). */
export const analyserVirements = action({ nom: "virements-clients.analyser", roles: "finance" }, () => async (user) => {
  const c = await contexte(user);
  if ("refus" in c) return { ok: false, error: c.refus };
  const bilan = await passerVirementsClients({ sansAvis: true });
  rafraichir();
  return { ok: true, ...bilan };
});

/**
 * Confirme un dépôt ou un versement (sans écriture comptable). Sans `attenduIds` : la proposition ; avec : le choix fait
 * dans la liste des sommes attendues (« Choisir un autre client / attendu »).
 */
export const confirmerVirement = action({ nom: "virements-clients.confirmer", roles: "finance" }, () => async (user, txId: string, attenduIds: string[] = []) => {
  const c = await contexte(user);
  if ("refus" in c) return { ok: false, error: c.refus };
  const r = await confirmerCoeur(c.db, String(txId ?? ""), ids(attenduIds), user.id);
  if (r.ok) rafraichir();
  return r.ok ? { ok: true, message: r.message } : { ok: false, error: r.error };
});

/**
 * Encaisse une facture avec ce virement, SUR CLIC EXPLICITE : paiement reçu + écriture comptable avec le compte de banque
 * de la transaction et sa date, puis le virement est relié au paiement.
 * L2B-23 : un virement qui paie DEUX factures est TOUT OU RIEN — les paiements sont enregistrés dans UNE transaction
 * (encaisserFactureTx, mêmes gardes que recordPaymentRecu) : la 2e refusée = aucun paiement. Le virement est relié au
 * 1er paiement (lien unique en base) ; la note de confirmation liste tous les paiements (lien multiple : lot 6).
 */
export const encaisserVirement = action({ nom: "virements-clients.encaisser", roles: "finance" }, () => async (user, txId: string, attenduIds: string[] = []) => {
  const c = await contexte(user);
  if ("refus" in c) return { ok: false, error: c.refus };
  const prep = await preparerEncaissement(c.db, String(txId ?? ""), ids(attenduIds));
  if (!prep.ok) return { ok: false, error: prep.error };
  const { encaisserFactureTx } = await import("@/lib/accounting/documents");
  const { marquerDepotRecu, rapprocherDepot } = await import("@/lib/projects/depot");
  const date = prep.tx.date.toISOString().slice(0, 10);
  let paiements: string[];
  try {
    paiements = await c.db.$transaction(async (tx) => {
      const faits: string[] = [];
      for (const p of prep.paiements) {
        faits.push(await encaisserFactureTx(tx, { invoiceId: p.invoiceId, montant: p.montant, compteBanqueId: prep.tx.compteGlId, date, createdById: user.id, organizationId: c.organizationId }));
      }
      return faits;
    });
  } catch (e) {
    return { ok: false, error: `${(e as Error).message || "Paiement non enregistré."} Aucun paiement n'a été enregistré.` };
  }
  // Module 16 (R9) : ces paiements règlent-ils le dépôt d'un projet ? (au mieux, comme recordPaymentRecu)
  for (const p of prep.paiements) await rapprocherDepot(p.invoiceId);
  // Paire facture + dépôt : le dépôt est marqué reçu (indicateur interne).
  for (const r of prep.refs.filter((x) => x.type === "DEPOT" && x.projectId)) await marquerDepotRecu(r.projectId!, prep.tx.date);
  if (paiements[0]) await lierAuPaiement(c.db, prep.tx.id, paiements[0]).catch(() => undefined);
  await noterConfirmation(c.db, prep.tx, prep.refs, user.id, paiements);
  for (const p of prep.paiements) revalidatePath(`/comptabilite/factures/${p.invoiceId}`);
  rafraichir();
  return { ok: true, message: `${paiements.length} paiement(s) enregistré(s).`, paiements };
});

/** « Ce n'est pas ça » : la proposition est écartée et ne reviendra plus pour ce virement. */
export const ecarterVirement = action({ nom: "virements-clients.ecarter", roles: "finance" }, () => async (user, txId: string) => {
  const c = await contexte(user);
  if ("refus" in c) return { ok: false, error: c.refus };
  const r = await ecarterCoeur(c.db, String(txId ?? ""));
  if (r.ok) rafraichir();
  return r.ok ? { ok: true, message: r.message } : { ok: false, error: r.error };
});

/** Combien le client a payé sur un projet : totaux seulement (aucune transaction bancaire), rôles des finances. */
export const payeParProjetAction = action({ nom: "virements-clients.payeParProjet", roles: "finance" }, () => async (_user, projectId: string) => {
  const r = await payeParProjet(String(projectId ?? ""));
  if (!r) return { ok: false, error: "Projet introuvable." };
  return { ok: true, ...r };
});
