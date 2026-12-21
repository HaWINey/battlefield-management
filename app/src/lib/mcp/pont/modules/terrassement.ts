/**
 * Pont MCP — Terrassement (lot 9, L9-03 première vague) : calculateur de vrac de la page /terrassement/calculateur.
 * Voir modules/leads.ts pour le modèle. Lectures seulement : calcul PUR (lib/terrassement/vrac.ts), rien n'est écrit
 * ni envoyé, aucune donnée de l'entreprise n'est lue. Mêmes rôles que l'estimateur (bureau).
 * Importé par catalogue.ts (ACTIONS_TERRASSEMENT).
 */
import {
  AVIS_VALEURS_DEFAUT, CAMIONS_VRAC, ETATS, MATERIAUX_VRAC, UNITES_LONGUEUR, UNITES_SURFACE, UNITES_VOLUME, calculerVrac, texteVrac,
  type EntreeVrac, type EtatVolume, type UniteLongueur, type UniteSurface, type UniteVolume,
} from "@/lib/terrassement/vrac";
import { S, exigerRole, nombre, str, type ActionMcp } from "../types";

const BUREAU = ["SUPERADMIN", "ADMIN", "OFFICE"] as const;
const unite = <U extends string>(v: unknown, permises: Record<U, unknown>, defaut: U): U => {
  const s = str(v).toLowerCase().replace("²", "2").replace("³", "3");
  return (s in permises ? s : defaut) as U;
};

export const ACTIONS_TERRASSEMENT: ActionMcp[] = [
  {
    nom: "terrassement.calculerVrac",
    module: "terrassement",
    categorie: "lecture",
    description:
      "Calculateur de vrac (page /terrassement/calculateur) : volume en place, foisonné (transport) et compacté, masse en tonnes MÉTRIQUES et nombre de voyages de camion (capacité en tonnes ET en volume, la plus contraignante décide, arrondi au-dessus). " +
      "Donner volume (+ volumeUnite m3|vg3|pi3) OU surface (+ surfaceUnite m2|pi2|vg2) et epaisseur (+ epaisseurUnite m|cm|mm|pi|po). etat = état du volume donné : EN_PLACE (excavation, dans le sol), FOISONNE (en vrac, camion) ou COMPACTE (fondation, remblai posé). " +
      "Facteurs : foisonnement = V foisonné ÷ V en place ; compaction = V foisonné ÷ V compacté ; densiteTm3 = t par m³ FOISONNÉ. densiteTm3 / foisonnement / compaction facultatifs remplacent ceux du matériau. " +
      "camion = code d'un camion type, ou camionTonnes et/ou camionVolume (+ camionVolumeUnite) ; reductionChargePct réduit la charge en tonnes (ex. dégel). " +
      `Matériaux : ${MATERIAUX_VRAC.map((m) => m.code).join(", ")} ; camions : ${CAMIONS_VRAC.map((c) => c.code).join(", ")} (détail : terrassement.materiauxVrac). ${AVIS_VALEURS_DEFAUT} Renvoie aussi « texte », un résumé à copier (aucun prix).`,
    schema: {
      type: "object",
      properties: {
        materiau: S.choix(MATERIAUX_VRAC.map((m) => m.code), "Code du matériau"),
        etat: S.choix(Object.keys(ETATS), "État du volume donné"),
        volume: S.nombre("Volume (au lieu de surface × épaisseur)"),
        volumeUnite: S.choix(Object.keys(UNITES_VOLUME), "Unité du volume (défaut m3)"),
        surface: S.nombre("Surface"),
        surfaceUnite: S.choix(Object.keys(UNITES_SURFACE), "Unité de la surface (défaut m2)"),
        epaisseur: S.nombre("Épaisseur"),
        epaisseurUnite: S.choix(Object.keys(UNITES_LONGUEUR), "Unité de l'épaisseur (défaut m)"),
        densiteTm3: S.nombre("Densité propre, t par m³ foisonné (facultatif)"),
        foisonnement: S.nombre("Foisonnement propre (facultatif)"),
        compaction: S.nombre("Compaction propre (facultatif)"),
        camion: S.choix(CAMIONS_VRAC.map((c) => c.code), "Camion type (facultatif)"),
        camionTonnes: S.nombre("Capacité propre du camion en tonnes métriques (au lieu d'un camion type)"),
        camionVolume: S.nombre("Capacité propre de la benne (au lieu d'un camion type)"),
        camionVolumeUnite: S.choix(Object.keys(UNITES_VOLUME), "Unité de la benne (défaut vg3)"),
        reductionChargePct: S.nombre("Réduction de la charge en tonnes, en % (ex. 20 en période de dégel)"),
      },
      required: ["materiau", "etat"],
    },
    exemple: { materiau: "MG20", etat: "COMPACTE", surface: 1200, surfaceUnite: "pi2", epaisseur: 12, epaisseurUnite: "po", camion: "DIX_ROUES" },
    appeler: async (a) => {
      await exigerRole(...BUREAU);
      const e: EntreeVrac = { etat: str(a.etat).toUpperCase() as EtatVolume, materiau: str(a.materiau) };
      const vol = nombre(a.volume);
      if (vol !== undefined) e.volume = { valeur: vol, unite: unite<UniteVolume>(a.volumeUnite, UNITES_VOLUME, "m3") };
      else {
        const s = nombre(a.surface);
        const ep = nombre(a.epaisseur);
        if (s !== undefined) e.surface = { valeur: s, unite: unite<UniteSurface>(a.surfaceUnite, UNITES_SURFACE, "m2") };
        if (ep !== undefined) e.epaisseur = { valeur: ep, unite: unite<UniteLongueur>(a.epaisseurUnite, UNITES_LONGUEUR, "m") };
      }
      const facteurs = { densiteTm3: nombre(a.densiteTm3), foisonnement: nombre(a.foisonnement), compaction: nombre(a.compaction) };
      if (Object.values(facteurs).some((v) => v !== undefined)) e.facteurs = facteurs;
      const capT = nombre(a.camionTonnes);
      const capV = nombre(a.camionVolume);
      if (capT !== undefined || capV !== undefined) {
        e.camion = { capaciteTonnes: capT, capaciteVolume: capV !== undefined ? { valeur: capV, unite: unite<UniteVolume>(a.camionVolumeUnite, UNITES_VOLUME, "vg3") } : undefined };
      } else if (str(a.camion)) e.camion = str(a.camion);
      const reduction = nombre(a.reductionChargePct);
      if (reduction !== undefined) e.reductionChargePct = reduction;
      const r = calculerVrac(e);
      return r.ok ? { ...r, texte: texteVrac(r) } : r;
    },
  },
  {
    nom: "terrassement.materiauxVrac",
    module: "terrassement",
    categorie: "lecture",
    description: `Tables du calculateur de vrac : matériaux (densité en t par m³ foisonné, foisonnement, compaction) et camions types (capacité en tonnes métriques et en m³ foisonnés). ${AVIS_VALEURS_DEFAUT}`,
    schema: { type: "object", properties: {} },
    appeler: async () => {
      await exigerRole(...BUREAU);
      return { materiaux: MATERIAUX_VRAC, camions: CAMIONS_VRAC, etats: ETATS, avis: AVIS_VALEURS_DEFAUT };
    },
  },
];
