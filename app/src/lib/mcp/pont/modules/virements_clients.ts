/**
 * Pont MCP — virements clients (app/(app)/comptabilite/banque/virements-clients/actions.ts). Voir modules/leads.ts.
 * Les virements entrants sont associés aux clients et aux sommes attendues (dépôt, versement, facture) par le montant et
 * le nom ; un dépôt SÛR est marqué reçu par la tâche des 2 heures, tout le reste se confirme ici.
 * Tout ce qui lit ou touche la banque : banquePrivee (chez Exemple, l'administrateur désigné seulement). payeParProjet ne montre que
 * des totaux du projet (aucune transaction) : pas banquePrivee.
 */
import {
  analyserVirements,
  confirmerVirement,
  ecarterVirement,
  encaisserVirement,
  payeParProjetAction,
  propositionsVirements,
} from "@/app/(app)/comptabilite/banque/virements-clients/actions";
import { S, liste, str, type ActionMcp } from "../types";

const ATTENDUS = S.liste("Optionnel : identifiants des sommes attendues choisies (champ `attendus[].id` de virements-clients.propositions, ex. DEPOT:<projet>, VERSEMENT:<projet>:2, FACTURE:<facture>). Sans : la proposition du virement.");

export const ACTIONS_VIREMENTS_CLIENTS: ActionMcp[] = [
  {
    nom: "virements-clients.propositions",
    module: "comptabilite",
    categorie: "lecture",
    banquePrivee: true,
    description:
      "Virements clients : virements ENTRANTS des 45 derniers jours avec le client et la somme attendue proposés (niveau SUR / PROBABLE / INCERTAIN, raison), ceux déjà confirmés, et la liste de tout ce que les clients doivent (dépôts non reçus, prochains versements des soumissions acceptées, soldes des factures envoyées), avec les contacts et numéros SOU- / FAC-.",
    schema: { type: "object", properties: {} },
    appeler: () => propositionsVirements(),
  },
  {
    nom: "virements-clients.payeParProjet",
    module: "comptabilite",
    categorie: "lecture",
    description:
      "Combien le client a payé sur un projet : total attendu (soumission acceptée + avenants acceptés, TTC), payé (paiements reçus sur les factures du projet + dépôt marqué reçu hors facture + versements confirmés, rien en double), reste, prochain versement (libellé, montant, moment) et détail par versement. Totaux seulement.",
    schema: { type: "object", properties: { projectId: S.id("Projet") }, required: ["projectId"] },
    appeler: (a) => payeParProjetAction(str(a.projectId)),
  },
  {
    nom: "virements-clients.confirmer",
    module: "comptabilite",
    categorie: "interne",
    banquePrivee: true,
    description:
      "Confirme qu'un virement entrant paie un DÉPÔT (marqué reçu à la date du virement) ou un VERSEMENT (noté, compté dans « payé » du projet). Aucune écriture comptable. Une facture se règle par virements-clients.encaisser.",
    schema: { type: "object", properties: { txId: S.id("Virement (virements-clients.propositions → txId)"), attendus: ATTENDUS }, required: ["txId"] },
    appeler: (a) => confirmerVirement(str(a.txId), liste(a.attendus)),
  },
  {
    nom: "virements-clients.encaisser",
    module: "comptabilite",
    categorie: "argent",
    banquePrivee: true,
    description:
      "Encaisse une ou deux FACTURES avec un virement entrant : paiement reçu enregistré (écriture comptable) sur le compte de banque du virement, à sa date, puis le virement est relié au paiement. Tout ou rien : si une des factures est refusée (déjà payée, montant supérieur au reste dû…), AUCUN paiement n'est enregistré.",
    schema: { type: "object", properties: { txId: S.id("Virement (virements-clients.propositions → txId)"), attendus: ATTENDUS }, required: ["txId"] },
    appeler: (a) => encaisserVirement(str(a.txId), liste(a.attendus)),
  },
  {
    nom: "virements-clients.ecarter",
    module: "comptabilite",
    categorie: "interne",
    banquePrivee: true,
    description: "« Ce n'est pas ça » : écarte la proposition d'un virement entrant ; ces sommes attendues ne lui seront plus proposées.",
    schema: { type: "object", properties: { txId: S.id("Virement (virements-clients.propositions → txId)") }, required: ["txId"] },
    appeler: (a) => ecarterVirement(str(a.txId)),
  },
  {
    nom: "virements-clients.analyser",
    module: "comptabilite",
    categorie: "interne",
    banquePrivee: true,
    description: "Relance tout de suite l'association des virements entrants aux clients (même passage que la tâche des 2 heures : un dépôt SÛR est marqué reçu, le reste devient une proposition). Aucune écriture comptable.",
    schema: { type: "object", properties: {} },
    appeler: () => analyserVirements(),
  },
];
