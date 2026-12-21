/**
 * L9-09 (vague 22) — lectures des billets de transport (logique : billets.ts ; actions : billets-actions.ts).
 * Lectures par l'organisation courante (prismaOrg) seulement. Aucun prix ni montant dans ce qui est lu ici, sauf le
 * libellé des factures fournisseurs proposées au rapprochement (bureau, rôles des finances : vérifié par l'appelant).
 */
import { prismaOrg } from "@/lib/organisation/db";
import {
  billetsCandidats, billetsSansBordereau, ecartRapprochement, totauxParMateriau,
  type BilletPur, type FacturePourRapprochement, type PropositionRapprochement, type SensBillet, type StatutBillet, type TotalMateriau,
} from "./billets";

export interface BilletLu extends BilletPur {
  numero: string | null;
  vendorNom: string | null;
  provenance: string | null;
  destination: string | null;
  bordereauTraces: string | null;
  documentId: string | null;
  recuScanId: string | null;
  note: string | null;
}

const versJour = (d: Date) => d.toISOString().slice(0, 10);
const num = (v: unknown) => (v == null ? null : Number(v));

type Ligne = {
  id: string; date: Date; numero: string | null; vendorId: string | null; materiau: string | null; tonnes: unknown; m3: unknown;
  provenance: string | null; destination: string | null; sens: string; bordereauTraces: string | null; documentId: string | null;
  recuScanId: string | null; billId: string | null; statut: string; note: string | null;
};

function versBillet(l: Ligne, noms: Map<string, string>): BilletLu {
  return {
    id: l.id, date: versJour(l.date), numero: l.numero, vendorId: l.vendorId, vendorNom: l.vendorId ? noms.get(l.vendorId) ?? null : null,
    materiau: l.materiau, tonnes: num(l.tonnes), m3: num(l.m3), provenance: l.provenance, destination: l.destination,
    sens: l.sens as SensBillet, bordereauTraces: l.bordereauTraces, documentId: l.documentId, recuScanId: l.recuScanId,
    billId: l.billId, statut: l.statut as StatutBillet, note: l.note,
  };
}

export interface BilletsDuProjet {
  billets: BilletLu[];
  totaux: TotalMateriau[];
  /** Projet avec une condition « Sols contaminés » requise (L9-10) : un billet SORTANT sans bordereau est signalé. */
  solsContamines: boolean;
  sansBordereau: string[];
  fournisseurs: { id: string; nom: string }[];
}

/** Billets d'un projet (visibilité du projet vérifiée par l'appelant), totaux par matériau et signalements. */
export async function lireBilletsProjet(projectId: string): Promise<BilletsDuProjet> {
  const { db } = await prismaOrg();
  const [lignes, sols, fournisseurs] = await Promise.all([
    db.billetTransport.findMany({ where: { projectId }, orderBy: [{ date: "desc" }, { createdAt: "desc" }] }),
    db.conditionDebut.count({ where: { projectId, type: "SOLS_CONTAMINES", statut: { not: "NON_REQUISE" } } }),
    db.vendor.findMany({ select: { id: true, nom: true }, orderBy: { nom: "asc" }, take: 500 }),
  ]);
  const noms = new Map(fournisseurs.map((f) => [f.id, f.nom]));
  const billets = lignes.map((l) => versBillet(l, noms));
  return { billets, totaux: totauxParMateriau(billets), solsContamines: sols > 0, sansBordereau: billetsSansBordereau(billets, sols > 0), fournisseurs };
}

export interface PropositionFacture extends PropositionRapprochement {
  facture: { id: string; numero: string; numeroFournisseur: string | null; date: string; vendorId: string; vendorNom: string };
  candidats: BilletLu[];
  /** Billets déjà rattachés à cette facture. */
  dejaRapproches: BilletLu[];
}

/** Billets non rapprochés du fournisseur et de la période d'une facture fournisseur, et l'écart en tonnes. N'écrit rien. */
export async function proposerPourFacture(billId: string): Promise<PropositionFacture | null> {
  const { db } = await prismaOrg();
  const bill = await db.bill.findFirst({
    where: { id: billId },
    select: { id: true, numero: true, numeroFournisseur: true, date: true, vendorId: true, vendor: { select: { nom: true } }, lignes: { select: { description: true, quantite: true } } },
  });
  if (!bill) return null;
  const lignes = await db.billetTransport.findMany({ where: { OR: [{ vendorId: bill.vendorId, billId: null }, { billId: bill.id }] }, orderBy: { date: "asc" } });
  const noms = new Map([[bill.vendorId, bill.vendor.nom]]);
  const billets = lignes.map((l) => versBillet(l, noms));
  const f: FacturePourRapprochement = { vendorId: bill.vendorId, date: versJour(bill.date), lignes: bill.lignes.map((l) => ({ description: l.description, quantite: Number(l.quantite) })) };
  const idsCandidats = new Set(billetsCandidats(f, billets).map((b) => b.id));
  const candidats = billets.filter((b) => idsCandidats.has(b.id));
  const dejaRapproches = billets.filter((b) => b.billId === bill.id);
  return {
    ...ecartRapprochement(f, [...dejaRapproches, ...candidats]),
    facture: { id: bill.id, numero: bill.numero, numeroFournisseur: bill.numeroFournisseur, date: f.date, vendorId: bill.vendorId, vendorNom: bill.vendor.nom },
    candidats, dejaRapproches,
  };
}

/** Factures fournisseurs récentes des fournisseurs qui ont des billets non rapprochés dans ce projet (choix du rapprochement). */
export async function facturesARapprocher(projectId: string): Promise<{ id: string; libelle: string }[]> {
  const { db } = await prismaOrg();
  const v = await db.billetTransport.findMany({ where: { projectId, billId: null, vendorId: { not: null } }, select: { vendorId: true }, distinct: ["vendorId"] });
  const vendorIds = v.map((x) => x.vendorId).filter((x): x is string => !!x);
  if (!vendorIds.length) return [];
  const depuis = new Date(Date.now() - 180 * 86_400_000);
  const bills = await db.bill.findMany({
    where: { vendorId: { in: vendorIds }, date: { gte: depuis } },
    select: { id: true, numero: true, numeroFournisseur: true, date: true, vendor: { select: { nom: true } } },
    orderBy: { date: "desc" }, take: 40,
  });
  return bills.map((b) => ({ id: b.id, libelle: `${b.numero}${b.numeroFournisseur ? ` (${b.numeroFournisseur})` : ""} — ${b.vendor.nom}, ${versJour(b.date)}` }));
}
