/**
 * Pont MCP — Widgets (vague 18) : planche de widgets de la personne du jeton (pages /widgets = « bureau » et
 * /m/widgets = « telephone »). Source : app/(app)/widgets/actions.ts et lib/widgets/. Chacun ne voit et ne change que
 * SA planche ; rien n'est envoyé. Importé par catalogue.ts (ACTIONS_WIDGETS).
 */
import { chargerPlanche, enregistrerPlanche, reinitialiser } from "@/app/(app)/widgets/actions";
import { catalogueCourant, lireUnWidget } from "@/lib/widgets/charger";
import { S, str, type ActionMcp } from "../types";

const ECRAN = S.choix(["bureau", "telephone"], "Écran : bureau (/widgets) ou telephone (/m/widgets)");
const ecran = (v: unknown) => (str(v) === "telephone" ? "telephone" : "bureau");

export const ACTIONS_WIDGETS: ActionMcp[] = [
  {
    nom: "widgets.catalogue",
    module: "widgets",
    categorie: "lecture",
    description:
      "Widgets que je peux poser sur ma planche (selon mon rôle et le forfait) : id « categorie.nom », titre, description, catégorie, icône, tailles offertes (petit / moyen / grand) et options réglables (cle, type nombre / texte / choix / bascule, défaut, bornes ou choix).",
    schema: { type: "object", properties: {} },
    appeler: async () => ({ ok: true, widgets: await catalogueCourant() }),
  },
  {
    nom: "widgets.planche",
    module: "widgets",
    categorie: "lecture",
    description:
      "Ma planche de widgets pour un écran : les widgets posés (cle, widgetId, taille, options, titre perso), si c'est la planche par défaut du rôle, et les DONNÉES actuelles de chaque widget (chiffre, liste, progression, série, répartition, actions, texte ou vide).",
    schema: { type: "object", properties: { ecran: ECRAN } },
    appeler: (a) => chargerPlanche(ecran(a.ecran)),
  },
  {
    nom: "widgets.enregistrerPlanche",
    module: "widgets",
    categorie: "interne",
    description:
      "REMPLACE ma planche de widgets pour un écran (relire widgets.planche puis renvoyer la liste complète modifiée). Chaque widget : { cle (unique, lettres / chiffres / - / _), widgetId (voir widgets.catalogue), taille (offerte par le widget), options (seulement les clés du widget), titre facultatif (60 caractères au plus) }. Au plus 40 widgets. Validation stricte : un widget inconnu ou non permis refuse tout.",
    schema: {
      type: "object",
      properties: { ecran: ECRAN, widgets: { type: "array", items: { type: "object" }, description: "Liste complète des widgets posés, dans l'ordre d'affichage" } },
      required: ["ecran", "widgets"],
    },
    exemple: { ecran: "telephone", widgets: [{ cle: "a1", widgetId: "terrain.ma-journee", taille: "grand", options: {} }] },
    appeler: (a) => enregistrerPlanche(ecran(a.ecran), a.widgets),
  },
  {
    nom: "widgets.reinitialiser",
    module: "widgets",
    categorie: "interne",
    description: "Remet ma planche de widgets par défaut (selon mon rôle) pour un écran : la planche enregistrée est oubliée.",
    schema: { type: "object", properties: { ecran: ECRAN }, required: ["ecran"] },
    appeler: (a) => reinitialiser(ecran(a.ecran)),
  },
  {
    nom: "widgets.lire",
    module: "widgets",
    categorie: "lecture",
    description:
      "Données actuelles d'UN widget (sans le poser) : widgetId (voir widgets.catalogue), options facultatives (clés du widget, sinon ses défauts), taille facultative. Utile pour répondre vite (« mes RDV du jour », « soumissions à signer »…).",
    schema: {
      type: "object",
      properties: { widgetId: S.texte("Id du widget, ex. ventes.rdv-du-jour"), options: S.objet("Options du widget (facultatif)"), taille: S.choix(["petit", "moyen", "grand"], "Taille (facultatif)") },
      required: ["widgetId"],
    },
    appeler: (a) => lireUnWidget(str(a.widgetId), a.options, str(a.taille) || undefined),
  },
];
