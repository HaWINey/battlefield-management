/**
 * Pont MCP — soumission → signature (2026-12-02) : page /devis/a-signer et ménage des soumissions de leads perdus
 * (app/(app)/devis/a-signer/actions.ts). Voir modules/leads.ts pour le modèle. Rien n'est envoyé aux clients.
 * Lot 1 (L1-04) : état de la page de signature (signable ou pourquoi pas), même règle que la page et la route.
 */
import { classerRefuseesLeadsPerdus } from "@/app/(app)/devis/a-signer/actions";
import { LIBELLE_MOTIF, soumissionsASigner, soumissionsDeLeadsPerdus } from "@/lib/soumissions/a-signer";
import { chargerEtatSignable, messageNonSignable } from "@/lib/soumissions/signable";
import { prismaOrg } from "@/lib/organisation/db";
import { S, exigerRole, str, type ActionMcp } from "../types";

const ROLES = ["ADMIN", "OFFICE"] as const;

export const ACTIONS_SIGNATURE: ActionMcp[] = [
  {
    nom: "devis.etatSignature",
    module: "devis",
    categorie: "lecture",
    description:
      "La page de signature en ligne d'une soumission accepte-t-elle une signature maintenant ? `signable` vrai/faux et `raison` : SIGNEE, BROUILLON (jamais signable : l'envoyer d'abord), FERMEE (refusée ou brouillon annulé), EXPIREE (statut EXPIRE ou date de validité passée, fin de journée à Québec), CONTRAT_A_FAIRE (contrat pas validé : contrat_apercu puis contrat_valider ; une soumission créée avant le 2026-12-01 et déjà envoyée signe sans contrat), CONTRAT_A_REVALIDER (soumission changée depuis la validation du contrat). `message` = le texte que le client voit à la place du formulaire. Même règle que la page publique et la route de signature.",
    schema: { type: "object", properties: { quoteId: S.id("Devis") }, required: ["quoteId"] },
    appeler: async (a) => {
      await exigerRole(...ROLES);
      const q = await (await prismaOrg()).db.quote.findUnique({ where: { id: str(a.quoteId) }, select: { id: true, numero: true, status: true, signedAt: true, brouillonAnnuleLe: true, dateValidite: true, createdAt: true } });
      if (!q) return { ok: false, error: "Devis introuvable." };
      const { etat, contrat } = await chargerEtatSignable(q);
      return etat.ok
        ? { numero: q.numero, statut: q.status, signable: true, raison: null, avecContrat: !!contrat }
        : { numero: q.numero, statut: q.status, signable: false, raison: etat.raison, message: messageNonSignable(etat.raison) };
    },
  },
  {
    nom: "devis.aSigner",
    module: "devis",
    categorie: "lecture",
    outil: "soumissions_a_signer",
    description:
      "Soumissions envoyées pas encore signées (page « Soumissions à signer »), dans l'ordre où appeler : motif CHAUDE (ouverte au moins 2 fois, revue cette semaine : le client hésite, l'appeler), PAS_OUVERTE (jamais ouverte après 3 jours : vérifier la réception), DECISION (14 jours et plus : obtenir une décision, sinon Plus tard / Perdu avec la raison). Inclut les soumissions d'un client SANS lead (2e projet d'un client déjà servi : `leadId` null, `lead` = nom du client, tâche d'appel rattachée au client) et celles déjà rattachées à un projet. Pour chacune : ouvertures du lien, dernière ouverture, jours depuis l'envoi (inconnu sans lead), montant, relances automatiques faites et prochaine, téléphone. Aussi : vieilles soumissions encore « envoyées » dont le lead est perdu (à classer refusées). Montants pour l'équipe seulement, jamais dans un message au client.",
    schema: { type: "object", properties: {} },
    appeler: async () => {
      await exigerRole(...ROLES);
      const [liste, perdus] = await Promise.all([soumissionsASigner(), soumissionsDeLeadsPerdus()]);
      return {
        soumissions: liste.map((s) => ({ ...s, motifLibelle: s.motif ? LIBELLE_MOTIF[s.motif] : "En cours" })),
        soumissionsDeLeadsPerdus: perdus.map((q) => ({ quoteId: q.id, numero: q.numero, lead: q.lead?.title ?? null })),
      };
    },
  },
  {
    nom: "devis.classerRefuseesLeadsPerdus",
    module: "devis",
    categorie: "interne",
    outil: "soumissions_classer_refusees",
    description: "Ménage : passe à « Refusée » chaque soumission encore « envoyée » dont le lead est PERDU (mêmes effets que le statut choisi à la main : relances de ces soumissions arrêtées). Rien n'est envoyé aux clients. Voir soumissions_a_signer.soumissionsDeLeadsPerdus avant.",
    schema: { type: "object", properties: {} },
    appeler: async () => {
      await exigerRole(...ROLES);
      return classerRefuseesLeadsPerdus();
    },
  },
];
