/**
 * Pont MCP — bons de commande (lot 6, fiche L6-03) : app/(app)/projets/bons-actions.ts et lib/achats/bons.ts. Voir
 * modules/leads.ts pour le modèle. Aucun outil dédié (plafond atteint) : tout passe par executer_action_crm.
 * Création depuis la liste d'achat : demarrage-projet.bonCommande (modules/demarrage_projet.ts, nom gardé).
 * Émettre un bon (= approuver : le montant devient un coût ENGAGÉ du coût projeté) : catégorie « argent » → approbation de
 * L'admin. RIEN n'est envoyé au fournisseur ; aucune donnée du client final sur le bon. Montants : rôles des finances.
 */
import { annulerBonCommande, creerBonManuel, emettreBonCommande, lierFactureBonCommande, modifierBonCommande, recevoirBonCommande } from "@/app/(app)/projets/bons-actions";
import { lireBon, lireBonsOuverts, lireBonsProjet, type ChampsBon } from "@/lib/achats/bons";
import { TYPES_BON } from "@/lib/achats/bons-regles";
import { exigerProjetVisible } from "@/lib/securite/acces-projet";
import { S, booleen, choisir, exigerRole, str, strOu, type ActionMcp } from "../types";

const LIGNES = {
  type: "array",
  description: "Lignes du bon (remplacent toutes les lignes en modification)",
  items: { type: "object", properties: { description: S.texte("Description"), quantite: S.nombre("Quantité (> 0)"), prixUnitaire: S.nombre("Prix unitaire HT ($, coût)") }, required: ["description", "quantite"] },
};
const CHAMPS = {
  vendorId: S.id("Fournisseur du catalogue (Vendor) ; null = texte libre"),
  fournisseur: S.texte("Nom du fournisseur (texte libre, si pas de vendorId)"),
  type: S.choix(TYPES_BON, "Type (poste de l'engagé) : MATERIAUX (défaut), SOUS_TRAITANCE, LOCATION"),
  note: S.texte("Note interne"),
  lignes: LIGNES,
};
const champs = (a: Record<string, unknown>): ChampsBon => {
  const c = choisir(a, ["vendorId", "fournisseur", "type", "note", "lignes"]) as ChampsBon;
  if (a.vendorId === null) c.vendorId = null;
  if (a.note === null) c.note = null;
  return c;
};

export const ACTIONS_BONS_COMMANDE: ActionMcp[] = [
  {
    nom: "bons.lister",
    module: "projets",
    categorie: "lecture",
    description:
      "Bons de commande : ceux d'un projet (projectId : tous les statuts), sinon les bons OUVERTS de l'entreprise (émis, pas entièrement reçus ou facturés ; filtre vendorId). Par bon : numéro BC-, fournisseur, type, statut (BROUILLON, ENVOYE = émis/approuvé, RECU_PARTIEL, RECU, ANNULE), montant HT, lignes (quantité commandée et reçue), factures fournisseurs liées, facturé, engagé restant (montant − facturé), avertissement d'écart > 2 %. Rôles des finances.",
    schema: { type: "object", properties: { projectId: S.id("Projet (optionnel)"), vendorId: S.id("Fournisseur (bons ouverts seulement)") } },
    appeler: async (a) => {
      const user = await exigerRole("ADMIN", "OFFICE");
      const projectId = strOu(a.projectId);
      if (projectId) {
        await exigerProjetVisible(user, projectId);
        return { bons: await lireBonsProjet(projectId) };
      }
      return { bons: await lireBonsOuverts({ vendorId: strOu(a.vendorId) }) };
    },
  },
  {
    nom: "bons.detail",
    module: "projets",
    categorie: "lecture",
    description: "Un bon de commande (même contenu que bons.lister) ; version imprimable dans le CRM : /projets/<projectId>/bons/<id>. Rôles des finances.",
    schema: { type: "object", properties: { id: S.id("Bon de commande") }, required: ["id"] },
    appeler: async (a) => {
      const user = await exigerRole("ADMIN", "OFFICE");
      const b = await lireBon(str(a.id));
      if (!b) return { ok: false, error: "Bon de commande introuvable." };
      await exigerProjetVisible(user, b.projectId);
      return { ...b, lienImpression: `/projets/${b.projectId}/bons/${b.id}` };
    },
  },
  {
    nom: "bons.creer",
    module: "projets",
    categorie: "interne",
    description: "Crée un bon de commande BROUILLON saisi à la main pour un projet (numéro BC- unique). Pour des articles de la liste d'achat : demarrage-projet.bonCommande. Rien n'est envoyé ; un brouillon n'est pas engagé.",
    schema: { type: "object", properties: { projectId: S.id("Projet"), ...CHAMPS }, required: ["projectId", "lignes"] },
    exemple: { projectId: "<projet>", vendorId: "<fournisseur>", type: "MATERIAUX", lignes: [{ description: "Gypse 1/2 po 4x8", quantite: 40, prixUnitaire: 18.5 }] },
    appeler: (a) => creerBonManuel(str(a.projectId), champs(a)),
  },
  {
    nom: "bons.modifier",
    module: "projets",
    categorie: "interne",
    description: "Modifie un bon BROUILLON (fournisseur, type, note ; lignes remplacées si fournies). Un bon émis ne se modifie plus.",
    schema: { type: "object", properties: { id: S.id("Bon de commande"), ...CHAMPS }, required: ["id"] },
    appeler: (a) => modifierBonCommande(str(a.id), champs(a)),
  },
  {
    nom: "bons.emettre",
    module: "projets",
    categorie: "argent",
    description: "Émet (approuve) un bon BROUILLON : son montant devient un coût ENGAGÉ dans le coût projeté du projet et ses articles de la liste d'achat passent « commandé ». Approbation de l'admin. Rien n'est envoyé au fournisseur (le bon s'imprime depuis la fiche du projet).",
    schema: { type: "object", properties: { id: S.id("Bon de commande") }, required: ["id"] },
    appeler: (a) => emettreBonCommande(str(a.id)),
  },
  {
    nom: "bons.recevoir",
    module: "projets",
    categorie: "interne",
    description: "Réception d'un bon émis : tout (tout: true) ou quantités reçues CUMULÉES par ligne (recu: [{ ligneId, quantiteRecue }]). Statut RECU si tout est reçu, sinon RECU_PARTIEL ; les articles complets de la liste d'achat passent « reçu ». Ne change pas l'engagé (seule la facture le fait).",
    schema: {
      type: "object",
      properties: {
        id: S.id("Bon de commande"),
        tout: S.bool("Tout est reçu"),
        recu: { type: "array", description: "Quantités reçues par ligne (cumul)", items: { type: "object", properties: { ligneId: S.id("Ligne du bon"), quantiteRecue: S.nombre("Quantité reçue à ce jour") }, required: ["ligneId", "quantiteRecue"] } },
      },
      required: ["id"],
    },
    appeler: (a) => recevoirBonCommande(str(a.id), booleen(a.tout) ? "tout" : Array.isArray(a.recu) ? (a.recu as { ligneId: string; quantiteRecue: number }[]).map((r) => ({ ligneId: str(r?.ligneId), quantiteRecue: Number(r?.quantiteRecue) })) : []),
  },
  {
    nom: "bons.annuler",
    module: "projets",
    categorie: "suppression",
    description: "Annule un bon (jamais supprimé) : brouillon, ou émis sans réception ni facture liée. Ses articles redeviennent « à acheter » et se libèrent pour un autre bon. Approbation de l'admin.",
    schema: { type: "object", properties: { id: S.id("Bon de commande") }, required: ["id"] },
    appeler: (a) => annulerBonCommande(str(a.id)),
  },
  {
    nom: "bons.lierFacture",
    module: "projets",
    categorie: "interne",
    description: "Lie une facture fournisseur (Bill, imputée au même projet) à un bon émis — ou la délie (delier: true). La facture compte déjà dans le réel : l'engagé du bon baisse d'autant (pas de double compte). Avertit si les factures liées s'écartent du bon de plus de 2 %. Ne crée ni ne modifie aucune écriture comptable.",
    schema: { type: "object", properties: { id: S.id("Bon de commande"), billId: S.id("Facture fournisseur"), delier: S.bool("Délier au lieu de lier") }, required: ["id", "billId"] },
    appeler: (a) => lierFactureBonCommande(str(a.id), str(a.billId), booleen(a.delier)),
  },
];
