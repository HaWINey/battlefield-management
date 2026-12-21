/**
 * Pont MCP — tablettes de pointage appairées (L5-08, vague 22). Source : app/(app)/equipe/kiosques/actions.ts (ADMIN).
 * Le connecteur ne reçoit JAMAIS de secret : la création rend l'id SANS le code d'appairage (affiché seulement à l'écran
 * de l'ADMIN, bouton « Nouveau code » de /equipe/kiosques) ; le jeton d'appareil n'existe qu'à la tablette. La remise
 * d'un code (equipe.kiosqueCode) est exclue (pont/exclusions.ts).
 */
import { creerAppareilKiosque, debloquerAppareilKiosque, listerAppareilsKiosque, revoquerAppareilKiosque } from "@/app/(app)/equipe/kiosques/actions";
import { S, str, type ActionMcp } from "../types";

export const ACTIONS_KIOSQUE: ActionMcp[] = [
  {
    nom: "equipe.kiosquesLister",
    module: "pointage",
    categorie: "lecture",
    description:
      "Tablettes de pointage (kiosque sur appareil dédié, page /borne sans session du bureau) : id, nom, appairée ou non, date d'appairage, dernière utilisation, code d'appairage en attente (date d'expiration seulement), révoquée le, IP et navigateur de l'appairage, bloquée (50 NIP ratés dans la journée). Jamais de jeton ni de code.",
    schema: { type: "object", properties: {} },
    appeler: () => listerAppareilsKiosque(),
  },
  {
    nom: "equipe.kiosqueCreer",
    module: "pointage",
    categorie: "interne",
    description:
      "Crée une tablette de pointage (ADMIN). Le code d'appairage n'est PAS rendu au connecteur : l'ADMIN l'affiche dans Équipe → Kiosques (« Nouveau code », 10 min, usage unique) et le tape sur la tablette, page /borne. La tablette ne voit que les prénoms des employés actifs à NIP et pointe entrée / sortie avec le NIP de l'employé.",
    schema: { type: "object", properties: { nom: S.texte("Nom de l'appareil (ex. Tablette de la roulotte)") }, required: ["nom"] },
    appeler: async (a) => {
      const r = await creerAppareilKiosque(str(a.nom));
      if (!r.ok) return r;
      return { ok: true, id: r.id, message: "Appareil créé. Code d'appairage : à afficher dans Équipe → Kiosques (« Nouveau code »), jamais par le connecteur." };
    },
  },
  {
    nom: "equipe.kiosqueRevoquer",
    module: "pointage",
    categorie: "suppression",
    description:
      "Révoque une tablette de pointage (définitif) : elle affichera « appareil révoqué » et ne pointera plus personne. Pour une tablette perdue ou volée. Id : voir equipe.kiosquesLister.",
    schema: { type: "object", properties: { id: S.id("Identifiant de l'appareil (equipe.kiosquesLister)") }, required: ["id"] },
    appeler: (a) => revoquerAppareilKiosque(str(a.id)),
  },
  {
    nom: "equipe.kiosqueDebloquer",
    module: "pointage",
    categorie: "interne",
    description:
      "Débloque une tablette de pointage bloquée pour la journée (50 NIP ratés) : ses compteurs d'échecs sont remis à zéro ; ceux de chaque employé (5 / 15 min) restent. Id : voir equipe.kiosquesLister.",
    schema: { type: "object", properties: { id: S.id("Identifiant de l'appareil (equipe.kiosquesLister)") }, required: ["id"] },
    appeler: (a) => debloquerAppareilKiosque(str(a.id)),
  },
];
