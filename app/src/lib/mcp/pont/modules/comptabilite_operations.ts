/**
 * Pont MCP — opérations du grand livre (lot 6, L6-08) : remise TPS/TVQ, transfert entre comptes, paiement de carte de
 * crédit, écriture manuelle, contrepassation d'une de ces opérations. Source : app/(app)/comptabilite/journal/operations-actions.ts.
 *
 * Toutes en catégorie argent (approbation de l'admin). ÉCRITURES DE LIVRES SEULEMENT : aucun paiement ni virement n'est
 * émis (le vrai virement = comptabilite.executerOperationBancaire). Ids des comptes : comptabilite.options.
 */
import {
  contrepasserOperation, ecritureManuelle, paiementCarte, remiseTaxes, transfertComptes,
} from "@/app/(app)/comptabilite/journal/operations-actions";
import { S, nombre, str, strOu, type ActionMcp } from "../types";

const LIVRES = "Écriture de livres seulement : aucun argent ne bouge à la banque.";

const lignesManuelles = (v: unknown) =>
  Array.isArray(v)
    ? v.map((l: Record<string, unknown>) => ({
        accountId: str(l.accountId),
        debit: nombre(l.debit) ?? 0,
        credit: nombre(l.credit) ?? 0,
        description: strOu(l.description) ?? null,
        projectId: strOu(l.projectId) ?? null,
      }))
    : [];

export const ACTIONS_COMPTABILITE_OPERATIONS: ActionMcp[] = [
  {
    nom: "comptabilite.remiseTaxes",
    module: "comptabilite",
    categorie: "argent",
    banquePrivee: true,
    description:
      `Enregistre au grand livre la remise TPS/TVQ d'un trimestre TERMINÉ (Dt 2200 TPS perçue, Dt 2210 TVQ perçue, Ct 1300 CTI, Ct 1310 RTI, Ct banque du net ; Dt banque si remboursement). Montants absents = ceux du grand livre (comptabilite.taxesTrimestres). Une seule remise par trimestre (corriger = comptabilite.contrepasserOperation puis réenregistrer). ${LIVRES}`,
    schema: {
      type: "object",
      properties: {
        periode: S.texte("Trimestre, ex. 2026-T3"),
        date: S.date("Date de la remise AAAA-MM-JJ (défaut : aujourd'hui), après la fin du trimestre"),
        banqueId: S.id("Compte de trésorerie qui a payé (comptabilite.options → comptesBanque)"),
        tpsPercue: S.nombre("TPS perçue (facultatif)"), cti: S.nombre("CTI (facultatif)"),
        tvqPercue: S.nombre("TVQ perçue (facultatif)"), rti: S.nombre("RTI (facultatif)"),
        description: S.texte("Description (facultatif)"),
      },
      required: ["periode", "banqueId"],
    },
    appeler: (a) => remiseTaxes({
      periode: str(a.periode), date: strOu(a.date) ?? null, banqueId: str(a.banqueId),
      tpsPercue: nombre(a.tpsPercue) ?? null, cti: nombre(a.cti) ?? null, tvqPercue: nombre(a.tvqPercue) ?? null, rti: nombre(a.rti) ?? null,
      description: strOu(a.description) ?? null,
    }),
  },
  {
    nom: "comptabilite.transfertComptes",
    module: "comptabilite",
    categorie: "argent",
    banquePrivee: true,
    description: `Enregistre un transfert entre deux comptes de trésorerie (Dt destination / Ct origine). ${LIVRES}`,
    schema: {
      type: "object",
      properties: {
        sourceId: S.id("Compte d'origine (trésorerie)"), destinationId: S.id("Compte de destination (trésorerie)"),
        montant: S.nombre("Montant en dollars (> 0)"), date: S.date("Date AAAA-MM-JJ (défaut : aujourd'hui)"), description: S.texte("Description (facultatif)"),
      },
      required: ["sourceId", "destinationId", "montant"],
    },
    appeler: (a) => transfertComptes({ sourceId: str(a.sourceId), destinationId: str(a.destinationId), montant: nombre(a.montant) ?? 0, date: strOu(a.date) ?? null, description: strOu(a.description) ?? null }),
  },
  {
    nom: "comptabilite.paiementCarte",
    module: "comptabilite",
    categorie: "argent",
    banquePrivee: true,
    description: `Enregistre le paiement du solde d'une carte de crédit (Dt compte de la carte, passif / Ct compte de trésorerie). ${LIVRES}`,
    schema: {
      type: "object",
      properties: {
        carteId: S.id("Compte de la carte de crédit (passif, ex. 2050)"), banqueId: S.id("Compte de trésorerie payeur"),
        montant: S.nombre("Montant en dollars (> 0)"), date: S.date("Date AAAA-MM-JJ (défaut : aujourd'hui)"), description: S.texte("Description (facultatif)"),
      },
      required: ["carteId", "banqueId", "montant"],
    },
    appeler: (a) => paiementCarte({ carteId: str(a.carteId), banqueId: str(a.banqueId), montant: nombre(a.montant) ?? 0, date: strOu(a.date) ?? null, description: strOu(a.description) ?? null }),
  },
  {
    nom: "comptabilite.ecritureManuelle",
    module: "comptabilite",
    categorie: "argent",
    description:
      `Écriture de journal libre (EJ-) : au moins 2 lignes, chacune un débit OU un crédit, total des débits = total des crédits au cent ; comptes actifs ; jamais 1100 (clients) ni 2000 (fournisseurs) ; date dans une période ouverte. Une ligne sur un compte bancaire exige l'accès à la banque. ${LIVRES}`,
    schema: {
      type: "object",
      properties: {
        description: S.texte("Description de l'écriture"),
        date: S.date("Date AAAA-MM-JJ (défaut : aujourd'hui)"),
        lignes: {
          type: "array",
          description: "Lignes : { accountId, debit? , credit?, description?, projectId? }",
          items: {
            type: "object",
            properties: { accountId: { type: "string" }, debit: { type: "number" }, credit: { type: "number" }, description: { type: "string" }, projectId: { type: "string" } },
            required: ["accountId"],
          },
        },
      },
      required: ["description", "lignes"],
    },
    exemple: { description: "Reclassement frais bancaires", date: "2026-12-01", lignes: [{ accountId: "<id 6310>", debit: 12.5 }, { accountId: "<id 6900>", credit: 12.5 }] },
    appeler: (a) => ecritureManuelle({ description: str(a.description), date: strOu(a.date) ?? null, lignes: lignesManuelles(a.lignes) }),
  },
  {
    nom: "comptabilite.contrepasserOperation",
    module: "comptabilite",
    categorie: "argent",
    description: "Corrige une écriture manuelle, un transfert, un paiement de carte ou une remise TPS/TVQ par CONTREPASSATION datée du jour (jamais d'édition). Refuse les écritures des pièces (facture, paiement, dépense : les annuler depuis la pièce).",
    schema: { type: "object", properties: { entryId: S.id("Écriture à contrepasser (comptabilite.ecriture)"), motif: S.texte("Motif (facultatif)") }, required: ["entryId"] },
    appeler: (a) => contrepasserOperation(str(a.entryId), strOu(a.motif) ?? null),
  },
];
