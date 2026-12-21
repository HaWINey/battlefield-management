/**
 * Règles de l'éclairage des armoires (L1 à L5), ajoutées au registre unique de scene/regles.ts. Module PUR.
 *  - faisabilité : DEL sous les hauts seulement s'il y a des armoires du haut au-dessus d'un comptoir ; corniche
 *    seulement s'il reste au moins 6 po sous le plafond ; plinthe lumineuse seulement sous des armoires du bas avec
 *    coup-de-pied ; intérieur seulement s'il y a des armoires vitrées ou des tiroirs ;
 *  - goût (désactivable) : rondelles sans cache-lumière = simple avertissement (le cache-lumière vient du lot des
 *    moulures, style `cacheLumiere` ; absent ou « aucun » = pas de cache).
 */

import { construireBoites, type Boite } from "../build";
import type { ContexteRegles, Interdit, Regle } from "./regles";
import { disponibilite } from "./eclairage-armoires";

type InterditBrut = Omit<Interdit, "regle" | "client" | "groupeClient"> & { client?: string };

const offert = (c: ContexteRegles, k: string) => !!(c.scene.styles as Record<string, unknown> | undefined)?.[k];
const valeur = (c: ContexteRegles, k: string): string | undefined =>
  offert(c, k) ? (c.choix.styles as Record<string, string> | undefined)?.[k] ?? (c.scene.styles as Record<string, { defaut: string }>)[k].defaut : undefined;

/** Boîtes des choix courants (mémorisées par contexte : plusieurs règles les lisent). */
const cache = new WeakMap<ContexteRegles, Boite[]>();
function boites(c: ContexteRegles): Boite[] {
  let b = cache.get(c);
  if (!b) { try { b = construireBoites(c.scene, c.choix); } catch { b = []; } cache.set(c, b); }
  return b;
}
const dispo = (c: ContexteRegles) => disponibilite(boites(c), c.scene.plafond);
const tiroirs = (c: ContexteRegles) => boites(c).some((b) => b.k === "caisson" && !b.sansPortes && (b.tiroir ?? b.h <= 36));

export const REGLES_ECLAIRAGE: readonly Regle[] = [
  {
    id: "del-sous-hauts",
    phraseClient: "Il faut des armoires du haut au-dessus d'un comptoir pour cette lumière.",
    genre: "faisabilite",
    titre: "DEL sous les armoires du haut",
    description: "Ruban, rondelles ou barre sous les armoires du haut demandent des armoires du haut au-dessus d'un comptoir (bas entre 50 et 60 po).",
    interdits: (c) => {
      if (!offert(c, "lumiereSousHauts") || dispo(c).sousHauts) return [];
      return ["ruban", "rondelles", "barre"].map((v): InterditBrut => ({ cible: "style", cle: "lumiereSousHauts", valeur: v, raison: "Il n'y a pas d'armoires du haut au-dessus d'un comptoir dans ce plan." }));
    },
    probleme: (c) => {
      const v = valeur(c, "lumiereSousHauts");
      return v && v !== "aucun" && !dispo(c).sousHauts ? [{ niveau: "avertissement", message: "Lumière sous les armoires du haut choisie, mais aucune armoire du haut au-dessus d'un comptoir : rien n'est posé." }] : [];
    },
  },
  {
    id: "corniche-plafond",
    phraseClient: "Les armoires montent jusqu'au plafond : pas de place au-dessus.",
    genre: "faisabilite",
    titre: "Corniche lumineuse : de la place sous le plafond",
    description: "La lumière au-dessus des armoires demande au moins 6 po entre le dessus des armoires du haut (ou des colonnes) et le plafond.",
    interdits: (c) => (offert(c, "lumiereCorniche") && !dispo(c).corniche
      ? [{ cible: "style", cle: "lumiereCorniche", valeur: "oui", raison: "Les armoires du haut montent jusqu'au plafond (moins de 6 po au-dessus) : pas de place pour une lumière." }]
      : []),
  },
  {
    id: "plinthe-lumineuse",
    phraseClient: "Il faut des armoires du bas posées au sol pour cette lumière.",
    genre: "faisabilite",
    titre: "Plinthe lumineuse sous les armoires du bas",
    description: "La plinthe lumineuse se pose sous la caisse des armoires du bas, au-dessus du coup-de-pied en retrait.",
    interdits: (c) => (offert(c, "lumierePlinthe") && !dispo(c).plinthe
      ? [{ cible: "style", cle: "lumierePlinthe", valeur: "oui", raison: "Il n'y a pas d'armoires du bas avec coup-de-pied dans ce plan." }]
      : []),
  },
  {
    id: "lumiere-interieure",
    phraseClient: "Il faut des armoires vitrées ou des tiroirs pour cette lumière.",
    genre: "faisabilite",
    titre: "Lumière intérieure : armoires vitrées ou tiroirs",
    description: "La lumière intérieure s'installe dans les armoires vitrées et les tiroirs (elle s'allume à l'ouverture).",
    interdits: (c) => (offert(c, "lumiereInterieur") && !dispo(c).vitrees && !tiroirs(c)
      ? [{ cible: "style", cle: "lumiereInterieur", valeur: "oui", raison: "Il n'y a ni armoire vitrée ni tiroir dans ce plan." }]
      : []),
  },
  {
    id: "rondelles-cache-lumiere",
    phraseClient: "Un cache-lumière est conseillé avec les rondelles.",
    genre: "gout",
    titre: "Rondelles : cache-lumière conseillé",
    description: "Les rondelles se voient sous les armoires du haut quand on est assis : un cache-lumière (moulure sous les armoires) est conseillé. Simple avertissement.",
    probleme: (c) => {
      if (valeur(c, "lumiereSousHauts") !== "rondelles" || !dispo(c).sousHauts) return [];
      const cacheLumiere = valeur(c, "cacheLumiere");
      return !cacheLumiere || cacheLumiere === "aucun"
        ? [{ niveau: "avertissement", message: "Rondelles sous les armoires du haut sans cache-lumière : un cache-lumière est conseillé (les rondelles se voient d'en bas)." }]
        : [];
    },
  },
];
