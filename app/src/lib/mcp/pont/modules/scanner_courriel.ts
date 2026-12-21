/**
 * Pont MCP — scan des factures reçues par courriel (app/(app)/scanner/actions-courriel.ts) : les courriels classés
 * « Facture » dans la boîte de l'entreprise entrent tout seuls dans la file des reçus à valider (scanner.file).
 */
import { courrielActiver } from "@/app/(app)/scanner/actions-courriel";
import { S, booleen, type ActionMcp } from "../types";

export const ACTIONS_SCANNER_COURRIEL: ActionMcp[] = [
  {
    nom: "scanner.courrielActiver",
    module: "scanner",
    categorie: "interne",
    operateurSeulement: true,
    description: "Active (actif: true) ou coupe (actif: false) le dépôt automatique des factures reçues par courriel dans la file des reçus à valider : courriels classés « Facture », pièces jointes PDF / images (sinon le texte du courriel), jamais nos propres envois. Activer repart de maintenant. Rien n'est envoyé, marqué lu ni déplacé dans la boîte.",
    schema: { type: "object", properties: { actif: S.bool("true = actif, false = coupé") }, required: ["actif"] },
    exemple: { actif: true },
    appeler: (a) => courrielActiver(booleen(a.actif)),
  },
];
