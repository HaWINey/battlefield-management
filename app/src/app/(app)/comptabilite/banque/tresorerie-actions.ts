"use server";

/**
 * Plan 20 phase 2b — « Trésorerie en direct » : soldes des comptes reliés (portail bancaire, carte de crédit), entrées/sorties du mois,
 * dépenses par catégorie, prévision 30 jours et alertes. Lecture seule. Chez Exemple : l'administrateur désigné seulement.
 * Le solde de la banque est celui lu au dernier import (bouton « Importer maintenant » pour le rafraîchir).
 */
import { Prisma } from "@prisma/client";
import { action } from "@/server/action";
import { prisma } from "@/lib/prisma";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { peutVoirBanqueDe, MESSAGE_FINANCES_PRIVEES } from "@/lib/finances-privees/verrou";
import { calculerTresorerie, type CompteTreso, type Echeance, type Tresorerie } from "@/lib/banque/tresorerie";

type Res = { ok: true; tresorerie: Tresorerie; genereLe: string } | { ok: false; error: string };

const n = (v: Prisma.Decimal | number | null | undefined) => (v === null || v === undefined ? 0 : Number(v));
const JOURS_HISTORIQUE = 180; // pour reconnaître une dépense inhabituelle au même marchand

export const tresorerieEnDirect = action({ nom: "comptabilite.tresorerieEnDirect", roles: "finance" }, () => async (user): Promise<Res> => {
  if (!peutVoirBanqueDe(user)) return { ok: false, error: MESSAGE_FINANCES_PRIVEES };
  const db = prismaPourOrg(prisma, await getOrgId());
  const maintenant = new Date();

  const banques = await db.bankAccount.findMany({ include: { account: { select: { id: true, numero: true, type: true } } }, orderBy: { nom: "asc" } });
  const comptes: CompteTreso[] = await Promise.all(
    banques.map(async (b) => {
      const agg = await db.journalLine.aggregate({ _sum: { debit: true, credit: true }, where: { accountId: b.accountId, journalEntry: { statut: "COMPTABILISE" } } });
      const net = n(agg._sum.debit) - n(agg._sum.credit);
      const nature = b.account.type === "PASSIF" ? "PASSIF" : "ACTIF";
      return {
        id: b.id,
        nom: b.nom,
        glNumero: b.account.numero,
        nature,
        soldeBanque: b.soldeBanque === null ? null : Number(b.soldeBanque),
        soldeLe: b.soldeLe,
        soldeGL: nature === "PASSIF" ? -net : net,
      };
    }),
  );

  const depuis = new Date(maintenant.getTime() - JOURS_HISTORIQUE * 86_400_000);
  const txs = await db.bankTransaction.findMany({
    where: { date: { gte: depuis }, statut: { not: "IGNORE" } },
    select: { bankAccountId: true, date: true, montant: true, categorie: true, contrepartie: true, description: true },
  });

  const [bills, invoices] = await Promise.all([
    db.bill.findMany({ where: { statut: { in: ["A_PAYER", "EN_RETARD"] } }, select: { numero: true, date: true, dateEcheance: true, total: true, vendor: { select: { nom: true } }, payments: { select: { montant: true } } } }),
    db.invoice.findMany({ where: { statut: { in: ["ENVOYEE", "EN_RETARD"] } }, select: { numero: true, date: true, dateEcheance: true, total: true, client: { select: { name: true } }, payments: { select: { montant: true } } } }),
  ]);
  const du = (total: Prisma.Decimal, p: { montant: Prisma.Decimal }[]) => n(total) - p.reduce((s, x) => s + n(x.montant), 0);
  const aPayer: Echeance[] = bills.map((b) => ({ numero: b.numero, tiers: b.vendor.nom, du: du(b.total, b.payments), echeance: b.dateEcheance ?? b.date }));
  const aRecevoir: Echeance[] = invoices.map((f) => ({ numero: f.numero, tiers: f.client.name, du: du(f.total, f.payments), echeance: f.dateEcheance ?? f.date }));

  const tresorerie = calculerTresorerie(
    comptes,
    txs.map((t) => ({ ...t, montant: Number(t.montant) })),
    aPayer,
    aRecevoir,
    maintenant,
  );
  return { ok: true, tresorerie, genereLe: maintenant.toISOString() };
});
