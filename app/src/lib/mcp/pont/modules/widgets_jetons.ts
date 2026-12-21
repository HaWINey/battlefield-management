/**
 * Pont MCP — Widgets sur l'écran d'accueil du téléphone (vague 18). Source : app/(app)/widgets/telephone/actions.ts.
 * Chacun ne voit et ne révoque que SES liens. La CRÉATION d'un lien est exclue du MCP (pont/exclusions.ts) : elle rend
 * un jeton secret montré une seule fois, qui n'a pas à passer par le connecteur.
 */
import { listerLiensWidgets, revoquerLienWidgets } from "@/app/(app)/widgets/telephone/actions";
import { S, str, type ActionMcp } from "../types";

export const ACTIONS_WIDGETS_JETONS: ActionMcp[] = [
  {
    nom: "widgets.jetonsLister",
    module: "widgets",
    categorie: "lecture",
    description:
      "Mes liens de widgets pour l'écran d'accueil du téléphone (Scriptable sur iPhone, KWGT sur Android) encore actifs : id, nom, titres des widgets (6 au plus), date de création, dernière lecture par le téléphone. Le jeton lui-même n'est jamais rendu (il n'est pas gardé).",
    schema: { type: "object", properties: {} },
    appeler: () => listerLiensWidgets(),
  },
  {
    nom: "widgets.jetonRevoquer",
    module: "widgets",
    categorie: "suppression",
    description:
      "Révoque UN de mes liens de widgets (définitif) : le widget du téléphone qui l'utilise affichera « Lien invalide ». Pour un téléphone perdu ou un lien partagé par erreur. Id : voir widgets.jetonsLister.",
    schema: { type: "object", properties: { id: S.id("Identifiant du lien (widgets.jetonsLister)") }, required: ["id"] },
    appeler: (a) => revoquerLienWidgets(str(a.id)),
  },
];
