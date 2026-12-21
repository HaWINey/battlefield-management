/**
 * Recherche globale (L3-06). Source : lib/actions/recherche.ts. Même recherche que la palette ⌘K du CRM, dans
 * l'entreprise du jeton seulement, filtrée par le rôle. Ne change rien.
 */
import { rechercheGlobale } from "@/lib/actions/recherche";
import { S, str, type ActionMcp } from "../types";

export const ACTIONS_RECHERCHE: ActionMcp[] = [
  {
    nom: "recherche.globale",
    module: "recherche",
    categorie: "lecture",
    description:
      "Une recherche comme ⌘K : nom, téléphone (chiffres seulement, n'importe quel format), courriel, adresse, numéro SOU- ou FAC-, sans accents ; plusieurs mots = chacun doit se trouver dans la fiche. Renvoie les fiches trouvées groupées par type (Lead, Client, Soumission, Projet, Facture, Employé, Partenaire, Sous-traitant, Fournisseur) avec le lien de la fiche (/leads/<id>…) et une 2e ligne (étape, ville, téléphone, client).",
    schema: { type: "object", properties: { q: S.texte("Texte cherché (au moins 2 caractères), ex. « 418 555 », « rue des Érables », « levesque », « SOU-2026-0123 »") }, required: ["q"] },
    exemple: { q: "418 555" },
    appeler: (a) => rechercheGlobale(str(a.q)),
  },
];
