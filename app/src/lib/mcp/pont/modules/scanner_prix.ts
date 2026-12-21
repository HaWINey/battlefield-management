/**
 * Pont MCP — prix des matériaux depuis une facture scannée (app/(app)/scanner/actions-prix.ts) : propositions (lecture)
 * et mise à jour de l'historique de prix de l'estimateur (VendorPrice FACTURE, coût interne, jamais montré au client).
 */
import { prixDepuisRecu, prixProposes } from "@/app/(app)/scanner/actions-prix";
import { S, str, strOu, type ActionMcp } from "../types";

/** { recuScanId } ou { expenseId } (un des deux). */
const ref = (a: Record<string, unknown>) => ({ recuScanId: strOu(a.recuScanId) ?? null, expenseId: strOu(a.expenseId) ?? null });

export const ACTIONS_SCANNER_PRIX: ActionMcp[] = [
  {
    nom: "scanner.prixProposes",
    module: "scanner",
    categorie: "lecture",
    description:
      "Prix de matériaux à mettre à jour d'après les LIGNES d'une facture déjà enregistrée (reçu de la file ENREGISTRE ou dépense) : pour chaque ligne reconnue avec certitude (code produit du fournisseur, ligne déjà associée, nom identique), le matériau du catalogue de l'estimateur, le prix de la facture par unité du matériau, le prix actuel, l'écart en % et la confiance (sure / probable). Aucune correspondance devinée.",
    schema: { type: "object", properties: { recuScanId: S.id("Reçu de la file (statut ENREGISTRE)"), expenseId: S.id("Dépense (au lieu du reçu)") } },
    appeler: (a) => prixProposes(ref(a)),
  },
  {
    nom: "scanner.prixDepuisRecu",
    module: "scanner",
    categorie: "interne",
    description:
      "Met à jour le prix (coût interne de l'estimateur, source FACTURE rang 1, daté de la facture) des matériaux choisis parmi scanner.prixProposes, au prix LU sur la facture. Un matériau non proposé pour cette facture est refusé. L'ancien prix reste dans l'historique ; un prix identique déjà enregistré n'est pas réécrit.",
    schema: {
      type: "object",
      properties: {
        recuScanId: S.id("Reçu de la file (statut ENREGISTRE)"),
        expenseId: S.id("Dépense (au lieu du reçu)"),
        materialIds: S.liste("Matériaux à mettre à jour (materialId de scanner.prixProposes)"),
      },
      required: ["materialIds"],
    },
    exemple: { recuScanId: "cm…", materialIds: ["cm…"] },
    appeler: (a) =>
      prixDepuisRecu(
        ref(a),
        (Array.isArray(a.materialIds) ? a.materialIds : []).map((x) => ({ materialId: str(x) })),
      ),
  },
];
