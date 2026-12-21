import { prisma } from "@/lib/prisma";
import { prismaOrg } from "@/lib/organisation/db";

/** Coûts agrégés d'un véhicule (montants HT, sans taxes). */
export interface VehiculeCouts {
  carburant: number;
  entretien: number;
  assurance: number;
  autres: number;
  factures: number; // factures fournisseur (Bill) liées
  amortCumule: number; // amortissement cumulé (via l'immobilisation)
  exploitation: number; // carburant + entretien + assurance + autres + factures
  coutAcquisition: number | null;
  valeurNette: number | null; // coût − amort. cumulé
}

const NUM_CARBURANT = "6100";
const NUM_ENTRETIEN = "6110";
const NUM_ASSURANCE = "6120";

function coutsVides(): VehiculeCouts {
  return {
    carburant: 0, entretien: 0, assurance: 0, autres: 0, factures: 0,
    amortCumule: 0, exploitation: 0, coutAcquisition: null, valeurNette: null,
  };
}

/**
 * Calcule les coûts par véhicule : dépenses (Expense) ventilées par compte,
 * factures fournisseur (Bill) liées, et amortissement cumulé via l'immobilisation
 * (écritures AMORTISSEMENT non contrepassées).
 */
export async function getVehiculesCouts(): Promise<{
  vehicules: Awaited<ReturnType<typeof prisma.vehicle.findMany>>;
  couts: Map<string, VehiculeCouts>;
}> {
  const { db } = await prismaOrg();
  const vehicules = await db.vehicle.findMany({
    orderBy: [{ actif: "desc" }, { nom: "asc" }],
    include: { vendor: { select: { nom: true } }, fixedAsset: true },
  });
  const couts = new Map<string, VehiculeCouts>();
  for (const v of vehicules) {
    const c = coutsVides();
    c.coutAcquisition = v.fixedAsset ? Number(v.fixedAsset.coutAcquisition) : (v.prixAchat != null ? Number(v.prixAchat) : null);
    couts.set(v.id, c);
  }
  if (vehicules.length === 0) return { vehicules, couts };

  const ids = vehicules.map((v) => v.id);

  // Dépenses ventilées par compte de charge.
  const expenses = await db.expense.findMany({
    where: { vehicleId: { in: ids } },
    select: { vehicleId: true, montant: true, compte: { select: { numero: true } } },
  });
  for (const e of expenses) {
    const c = couts.get(e.vehicleId!);
    if (!c) continue;
    const m = Number(e.montant);
    const num = e.compte.numero;
    if (num === NUM_CARBURANT) c.carburant += m;
    else if (num === NUM_ENTRETIEN) c.entretien += m;
    else if (num === NUM_ASSURANCE) c.assurance += m;
    else c.autres += m;
  }

  // Factures fournisseur liées (hors brouillon).
  const bills = await db.bill.findMany({
    where: { vehicleId: { in: ids }, statut: { not: "BROUILLON" } },
    select: { vehicleId: true, sousTotal: true },
  });
  for (const b of bills) {
    const c = couts.get(b.vehicleId!);
    if (c) c.factures += Number(b.sousTotal);
  }

  // Amortissement cumulé : crédits des écritures AMORTISSEMENT (non contrepassées)
  // dont le sourceId commence par l'id de l'immobilisation du véhicule.
  const assetToVehicle = new Map<string, string>();
  for (const v of vehicules) if (v.fixedAssetId) assetToVehicle.set(v.fixedAssetId, v.id);
  if (assetToVehicle.size > 0) {
    const lignes = await db.journalLine.findMany({
      where: {
        credit: { gt: 0 },
        journalEntry: { sourceType: "AMORTISSEMENT", reversedBy: null, reversalOfId: null },
      },
      select: { credit: true, journalEntry: { select: { sourceId: true } } },
    });
    for (const l of lignes) {
      const src = l.journalEntry.sourceId ?? "";
      const assetId = src.split(":")[0];
      const vehId = assetToVehicle.get(assetId);
      if (!vehId) continue;
      const c = couts.get(vehId);
      if (c) c.amortCumule += Number(l.credit);
    }
  }

  for (const c of couts.values()) {
    c.exploitation = c.carburant + c.entretien + c.assurance + c.autres + c.factures;
    c.valeurNette = c.coutAcquisition != null ? Math.round((c.coutAcquisition - c.amortCumule) * 100) / 100 : null;
  }

  return { vehicules, couts };
}
