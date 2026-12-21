/**
 * Pont MCP — liste des projets, lot 3 (plan projets-refonte). Fichier à part de modules/projets.ts (plusieurs chantiers
 * en parallèle). Sources : app/(app)/projets/lot-actions.ts (dupliquer) ; lecture des soumissions acceptées sans projet
 * (bouton « Depuis une soumission » de /projets, qui lance ensuite demarrage-projet.demarrer).
 */
import { dupliquerProjet } from "@/app/(app)/projets/lot-actions";
import { prismaOrg } from "@/lib/organisation/db";
import { canEditFinance } from "@/lib/session";
import { S, exigerRole, str, strOu, type ActionMcp } from "../types";

export const ACTIONS_PROJETS_LISTE: ActionMcp[] = [
  {
    nom: "projets.dupliquer",
    module: "projets",
    categorie: "interne",
    description:
      "Duplique un projet : nouveau projet PLANIFIÉ « <nom> (copie) » (ou `nom`), même client ou `clientId`, avec ses tâches du Gantt (progression remise à 0, dépendances recopiées), sa liste d'achat (tout « à acheter », sans bon de commande ni facture) et son équipement (« à réserver »). Jamais les heures pointées, factures, dépenses, documents ni le plan de démarrage. `dateDebut` (AAAA-MM-JJ) fait glisser toutes les dates en jours ouvrables ; sans date, elles sont gardées. N'avise personne.",
    schema: {
      type: "object",
      properties: {
        id: S.id("Projet à dupliquer"),
        clientId: S.id("Client du nouveau projet (défaut : le même)"),
        dateDebut: S.date("Premier jour du nouveau projet (facultatif)"),
        nom: S.texte("Nom du nouveau projet (défaut : « <nom> (copie) »)"),
      },
      required: ["id"],
    },
    appeler: (a) => dupliquerProjet(str(a.id), { clientId: strOu(a.clientId) ?? null, dateDebut: strOu(a.dateDebut) ?? null, nom: strOu(a.nom) ?? null }),
  },
  {
    nom: "projets.soumissionsSansProjet",
    module: "projets",
    categorie: "lecture",
    description:
      "Soumissions ACCEPTÉES (signées) qui n'ont pas encore de projet : de quoi créer un projet avec son plan (demarrage-projet.demarrer avec quoteId, dryRun: true pour l'aperçu puis false pour générer). Total TTC seulement pour les rôles des finances.",
    schema: { type: "object", properties: {} },
    appeler: async () => {
      const user = await exigerRole("ADMIN", "OFFICE");
      const { db } = await prismaOrg();
      const q = await db.quote.findMany({
        where: { status: "ACCEPTE", projectId: null },
        orderBy: { signedAt: "desc" },
        take: 100,
        select: { id: true, numero: true, titre: true, signedAt: true, total: true, client: { select: { name: true } }, lead: { select: { title: true } } },
      });
      const finance = canEditFinance(user.role);
      return q.map((x) => ({
        quoteId: x.id, numero: x.numero, titre: x.titre, client: x.client?.name ?? x.lead?.title ?? null, signeeLe: x.signedAt?.toISOString().slice(0, 10) ?? null,
        ...(finance ? { totalTTC: Number(x.total) } : {}),
      }));
    },
  },
];
