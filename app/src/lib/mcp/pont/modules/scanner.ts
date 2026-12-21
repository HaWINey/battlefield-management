/**
 * Pont MCP — module scanner (app/(app)/scanner/actions.ts) : file des reçus scannés (lecture, validation, rejet,
 * relecture, valider les sûrs), ménage (reçus sans dépense, dépenses sans reçu, joindre), dépense avec taxes exactes,
 * lead depuis une fiche lue.
 */
import {
  createExpenseFromScan, createLeadFromScan, fileScanner, getScanOptions, joindreRecu, menageScanner, rejeterRecu, relireRecu, validerRecu, validerSurs,
} from "@/app/(app)/scanner/actions";
import type { PartRepartition, ValidationRecu } from "@/lib/scan/types";
import { EXPENSE_CATEGORIES } from "@/lib/receipt-ai";
import { LEAD_SCAN_SOURCES } from "@/lib/lead-scan-ai";
import { S, booleen, liste, nombre, str, strOu, type ActionMcp } from "../types";

const CATEGORIES = EXPENSE_CATEGORIES.map((c) => c.label);

/** Arguments JSON → ValidationRecu (contrat lib/scan/types.ts). */
function validation(a: Record<string, unknown>): ValidationRecu {
  const parts: PartRepartition[] = Array.isArray(a.repartition)
    ? (a.repartition as Record<string, unknown>[]).filter((x) => x && typeof x === "object").map((x) => ({
        categorie: str(x.categorie),
        projectId: strOu(x.projectId) ?? null,
        montant: nombre(x.montant) ?? 0,
        description: strOu(x.description) ?? null,
      }))
    : [];
  return {
    recuScanId: strOu(a.recuScanId) ?? null,
    mode: str(a.mode) === "A_PAYER" ? "A_PAYER" : "PAYEE",
    date: str(a.date),
    heure: strOu(a.heure) ?? null,
    fournisseur: str(a.fournisseur),
    categorie: str(a.categorie),
    description: strOu(a.description) ?? null,
    sousTotal: nombre(a.sousTotal) ?? 0,
    tps: nombre(a.tps) ?? 0,
    tvq: nombre(a.tvq) ?? 0,
    pourboire: nombre(a.pourboire) ?? 0,
    compteBanqueId: strOu(a.compteBanqueId) ?? null,
    projectId: strOu(a.projectId) ?? null,
    fraisGeneraux: booleen(a.fraisGeneraux),
    vehicleId: strOu(a.vehicleId) ?? null,
    odometre: nombre(a.odometre) ?? null,
    litres: nombre(a.litres) ?? null,
    numeroPiece: strOu(a.numeroPiece) ?? null,
    echeance: strOu(a.echeance) ?? null,
    repartition: parts,
    transactionId: strOu(a.transactionId) ?? null,
    confirmerDoublon: booleen(a.confirmerDoublon),
    documentId: strOu(a.documentId) ?? null,
  };
}

const LEAD = {
  nom: S.texte("Nom complet"),
  telephone: S.texte("Téléphone"),
  courriel: S.texte("Courriel"),
  adresse: S.texte("Adresse"),
  ville: S.texte("Ville"),
  codePostal: S.texte("Code postal"),
  projet: S.texte("Projet en quelques mots"),
  source: S.choix(LEAD_SCAN_SOURCES, "Provenance"),
  details: S.objet("Détails : { description?, budget?, echeancier?, typePropriete?, statutClient?, disponibilite?, plateforme?, referenceExterne?, coutLead?, telephone2?, autres?: [{label, valeur}] }"),
};

const lead = (a: Record<string, unknown>, texterMaintenant: boolean) =>
  createLeadFromScan({
    nom: str(a.nom),
    telephone: strOu(a.telephone) ?? null,
    courriel: strOu(a.courriel) ?? null,
    adresse: strOu(a.adresse) ?? null,
    ville: strOu(a.ville) ?? null,
    codePostal: strOu(a.codePostal) ?? null,
    projet: strOu(a.projet) ?? null,
    details: a.details && typeof a.details === "object" ? (a.details as never) : undefined,
    source: (strOu(a.source) as never) ?? null,
    texterMaintenant,
  });

export const ACTIONS_SCANNER: ActionMcp[] = [
  {
    nom: "scanner.options",
    module: "scanner",
    categorie: "lecture",
    description: "Options du scanner : comptes de banque / carte (ids), projets actifs, véhicules (pour scanner.depense).",
    schema: { type: "object", properties: {} },
    appeler: () => getScanOptions(),
  },
  {
    nom: "scanner.file",
    module: "scanner",
    categorie: "lecture",
    description: "File « À valider » des reçus et factures scannés (à lire, lus, en erreur) : lecture de l'IA (fournisseur, date, heure d'achat, montants, numéro de pièce, lignes, mode de paiement, 4 derniers chiffres de la carte `carteFin`, montant débité sur le coupon de carte `montantPayeCarte` qui peut différer du total en cas de paiement partiel…), contrôles, suggestions (fournisseur connu, doublons, « Payé par », projet ; relevé bancaire seulement avec l'accès à la banque) et « sur ».",
    schema: { type: "object", properties: {} },
    appeler: () => fileScanner(),
  },
  {
    nom: "scanner.valider",
    module: "scanner",
    categorie: "argent",
    description: "Valide un reçu lu et le COMPTABILISE : mode PAYEE = dépense payée (compteBanqueId requis), mode A_PAYER = facture fournisseur à payer (echeance) ; repartition (2 parts ou plus, somme = sousTotal + pourboire) = facture répartie par catégorie / projet. Projet exigé pour Matériaux et Sous-traitance sauf fraisGeneraux. Doublon certain → refusé (doublons renvoyés) sauf confirmerDoublon. transactionId = relier la transaction du relevé (accès à la banque requis, total = montant du relevé).",
    schema: {
      type: "object",
      properties: {
        recuScanId: S.id("Reçu de la file (scanner.file) ; absent = saisie sans file"),
        mode: S.choix(["PAYEE", "A_PAYER"], "PAYEE = déjà payée ; A_PAYER = facture à payer plus tard"),
        date: S.date(),
        heure: S.texte("Heure d'achat HH:MM"),
        fournisseur: S.texte("Fournisseur"),
        categorie: S.choix(CATEGORIES, "Catégorie (sans répartition)"),
        description: S.texte("Description"),
        sousTotal: S.nombre("Sous-total avant taxes"),
        tps: S.nombre("TPS du reçu"),
        tvq: S.nombre("TVQ du reçu"),
        pourboire: S.nombre("Pourboire (défaut 0)"),
        compteBanqueId: S.id("Payé par (scanner.options), requis en mode PAYEE"),
        projectId: S.id("Projet (sans répartition)"),
        fraisGeneraux: S.bool("Volontairement sans projet (frais généraux)"),
        vehicleId: S.id("Véhicule"),
        odometre: S.nombre("Odomètre"),
        litres: S.nombre("Litres (carburant)"),
        numeroPiece: S.texte("Numéro de facture / reçu"),
        echeance: S.date("Échéance AAAA-MM-JJ (mode A_PAYER)"),
        repartition: { type: "array", description: "Parts (2 ou plus) : { categorie, projectId?, montant (avant taxes), description? }", items: { type: "object" } },
        transactionId: S.id("Transaction du relevé à relier (mode PAYEE)"),
        confirmerDoublon: S.bool("Enregistrer malgré un doublon certain"),
        documentId: S.id("Reçu archivé (sans élément de file)"),
      },
      required: ["mode", "date", "fournisseur", "sousTotal", "tps", "tvq"],
    },
    exemple: { recuScanId: "cm…", mode: "PAYEE", date: "2026-12-17", heure: "14:05", fournisseur: "Patrick Morin", "categorie": "Matériaux & Fournitures", sousTotal: 100, tps: 5, tvq: 9.98, pourboire: 0, compteBanqueId: "cm…", projectId: "cm…", fraisGeneraux: false, numeroPiece: "F-12345", repartition: [], confirmerDoublon: false },
    appeler: (a) => validerRecu(validation(a)),
  },
  {
    nom: "scanner.validerSurs",
    module: "scanner",
    categorie: "argent",
    description: "« Valider les sûrs » : enregistre et COMPTABILISE chaque reçu de la file encore « sûr » avec sa lecture et ses suggestions ; renvoie { valides: [{id, numero}], laisses: [{id, raison}] }.",
    schema: { type: "object", properties: { ids: S.liste("Reçus de la file (scanner.file)") }, required: ["ids"] },
    appeler: (a) => validerSurs(liste(a.ids)),
  },
  {
    nom: "scanner.rejeter",
    module: "scanner",
    categorie: "interne",
    description: "Rejette un reçu de la file (rien n'est comptabilisé ; il quitte la file et reste dans les documents).",
    schema: { type: "object", properties: { id: S.id("Reçu de la file") }, required: ["id"] },
    appeler: (a) => rejeterRecu(str(a.id)),
  },
  {
    nom: "scanner.relire",
    module: "scanner",
    categorie: "interne",
    description: "Relance la lecture par l'IA d'un reçu de la file lu ou en erreur (ex. quota atteint, lecture douteuse).",
    schema: { type: "object", properties: { id: S.id("Reçu de la file") }, required: ["id"] },
    appeler: (a) => relireRecu(str(a.id)),
  },
  {
    nom: "scanner.menage",
    module: "scanner",
    categorie: "lecture",
    description: "Ménage : reçus archivés par le scan reliés à aucune dépense ni facture (recusSansDepense), dépenses des 90 derniers jours sans reçu joint (depensesSansRecu).",
    schema: { type: "object", properties: {} },
    appeler: () => menageScanner(),
  },
  {
    nom: "scanner.joindreRecu",
    module: "scanner",
    categorie: "interne",
    description: "Joint un reçu archivé (documentId, voir scanner.menage) à une dépense déjà saisie qui n'en a pas. Ne change aucun montant.",
    schema: { type: "object", properties: { expenseId: S.id("Dépense"), documentId: S.id("Reçu archivé") }, required: ["expenseId", "documentId"] },
    appeler: (a) => joindreRecu(str(a.expenseId), str(a.documentId)),
  },
  {
    nom: "scanner.depense",
    module: "scanner",
    categorie: "argent",
    description: "Enregistre ET COMPTABILISE une dépense avec les taxes EXACTES d'un reçu (TPS, TVQ, pourboire non taxable), rattachable à un projet ou un véhicule (odomètre). Projet exigé pour Matériaux et Sous-traitance sauf fraisGeneraux ; doublon certain refusé sauf confirmerDoublon. Pour une facture à payer ou répartie : scanner.valider.",
    schema: {
      type: "object",
      properties: {
        date: S.date(),
        fournisseur: S.texte("Fournisseur"),
        categorie: S.choix(CATEGORIES, "Catégorie"),
        description: S.texte("Description"),
        sousTotal: S.nombre("Sous-total avant taxes"),
        tps: S.nombre("TPS du reçu"),
        tvq: S.nombre("TVQ du reçu"),
        pourboire: S.nombre("Pourboire (défaut 0)"),
        compteBanqueId: S.id("Compte payeur (scanner.options)"),
        projectId: S.id("Projet"),
        vehicleId: S.id("Véhicule"),
        odometre: S.nombre("Odomètre au plein"),
        documentId: S.id("Reçu déjà archivé dans les documents"),
        heure: S.texte("Heure d'achat HH:MM"),
        numeroPiece: S.texte("Numéro de facture / reçu"),
        litres: S.nombre("Litres (carburant)"),
        fraisGeneraux: S.bool("Volontairement sans projet (frais généraux)"),
        confirmerDoublon: S.bool("Enregistrer malgré un doublon certain"),
      },
      required: ["date", "fournisseur", "categorie", "sousTotal", "tps", "tvq", "compteBanqueId"],
    },
    appeler: (a) =>
      createExpenseFromScan({
        date: str(a.date),
        fournisseur: str(a.fournisseur),
        categorie: str(a.categorie),
        description: strOu(a.description) ?? null,
        sousTotal: nombre(a.sousTotal) ?? 0,
        tps: nombre(a.tps) ?? 0,
        tvq: nombre(a.tvq) ?? 0,
        pourboire: nombre(a.pourboire) ?? 0,
        compteBanqueId: str(a.compteBanqueId),
        projectId: strOu(a.projectId) ?? null,
        vehicleId: strOu(a.vehicleId) ?? null,
        odometre: nombre(a.odometre) ?? null,
        documentId: strOu(a.documentId) ?? null,
        heure: strOu(a.heure) ?? null,
        numeroPiece: strOu(a.numeroPiece) ?? null,
        litres: nombre(a.litres) ?? null,
        fraisGeneraux: booleen(a.fraisGeneraux),
        confirmerDoublon: booleen(a.confirmerDoublon),
      }),
  },
  {
    nom: "scanner.lead",
    module: "scanner",
    categorie: "interne",
    description: "Crée un lead depuis une fiche de demande lue (SoumissionRénovation, capture, courriel…), avec contrôle de doublon, SANS texto. Pour que l'IA (signée « Exemple ») envoie le premier texto : scanner.leadEtTexter.",
    schema: { type: "object", properties: LEAD, required: ["nom"] },
    appeler: (a) => lead(a, false),
  },
  {
    nom: "scanner.leadEtTexter",
    module: "scanner",
    categorie: "sortant",
    description: "Crée un lead depuis une fiche lue ET l'IA envoie le premier texto (différé pendant les heures de silence), plus un courriel si prévu.",
    schema: { type: "object", properties: LEAD, required: ["nom", "telephone"] },
    appeler: (a) => lead(a, true),
  },
];
