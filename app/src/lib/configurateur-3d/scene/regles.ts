/**
 * RÈGLES du configurateur : compatibilités et dépendances entre options, en UN seul endroit. Module PUR.
 *
 * Utilisé partout :
 *  - page client : valeur impossible grisée avec sa raison (valeursInterdites) ;
 *  - validation de la scène et des opérations (problemesScene, erreursCeramique) ;
 *  - choix reçus du client (corrigerChoix : une valeur devenue impossible revient à une valeur permise) ;
 *  - MCP (configurateur.regles, et les messages de validation).
 *
 * Chaque règle est déclarative : un identifiant, un genre, un titre, une description en français et ses vérifications.
 * Genres : « faisabilite » (ça ne se fabrique pas ou ça ne fonctionne pas), « securite », « gout » (choix esthétique).
 * Seules les règles « de goût » peuvent être désactivées (réglages de l'entreprise → `scene.regles.desactivees`).
 */

import { modulesActifs, type ModuleActif } from "../build";
import { caissePrincipale, construireBoites, type Boite } from "../build";
import { CLES_AMENAGEMENTS, DEF_AMENAGEMENT, estCleAmenagement, normaliserAmenagements, TYPES_AVEC_AMENAGEMENTS, type CleAmenagement } from "./amenagements";
import { messageCombinaison, posesDuFormat } from "../materials/ceramique";
import { choixParDefaut, completerChoix, tousLesMurs, type Choix, type ConfigScene, type Module, type RoleFini } from "./schema";
import { CLES_CERAMIQUE, STYLES, type CleStyle } from "./styles";
import { repereLibre } from "../build/repere";
import { largeurVaniteEffective, valeurSdb } from "./salle-de-bain";
import { estDrainLineaire, LARGEUR_MIN_DOUBLE } from "./salle-de-bain-liste";
import { REGLES_ECLAIRAGE } from "./regles-eclairage";
import { REGLES_MOBILIER } from "./regles-mobilier";
import { REGLES_MOULURES } from "./moulures";
import { HAUTEUR_ROBINET, STYLES_ROBINET } from "./equipements-liste";
import { REGLES_GADGETS } from "./gadgets";
import { HOTTE, TYPES_CUISSON, TYPES_HOTTE, Z_CUISSON } from "../build/placement";
import { detecterCoins, distanceAuCoin, niveauDe, raisonTypeImpossible, resoudreCoin, typeDeValeur, COIN, type ModuleCoin, type ModuleMural } from "./coins";

export type GenreRegle = "faisabilite" | "securite" | "gout";
export const NOMS_GENRES: Record<GenreRegle, string> = { faisabilite: "Faisabilité", securite: "Sécurité", gout: "Goût" };

export interface Interdit {
  regle: string;
  cible: "style" | "role" | "variante" | "amenagement";
  /** Clé du style, rôle de fini, id de zone (variante) ou id du module d'armoire (aménagement). */
  cle: string;
  /** Valeur interdite (absente : toute la cible, ex. le fini des poignées). */
  valeur?: string;
  /** Raison détaillée (éditeur, validation, MCP) : peut nommer les modules et donner les mesures. */
  raison: string;
  /** Côté CLIENT : raison précise sans identifiant interne (survol, appui sur l'option grisée). */
  client: string;
  /** Côté CLIENT : phrase courte et humaine, une par groupe d'options grisées. */
  groupeClient: string;
}

export interface Probleme { regle: string; niveau: "erreur" | "avertissement"; message: string }

/** Contexte d'évaluation : scène, choix complets, modules actifs (calculés une fois). */
export interface ContexteRegles { scene: ConfigScene; choix: Choix; actifs: ModuleActif[] }

export interface Regle {
  id: string;
  genre: GenreRegle;
  titre: string;
  description: string;
  /** Valeurs impossibles avec les choix courants. */
  interdits?: (c: ContexteRegles) => (Omit<Interdit, "regle" | "client" | "groupeClient"> & { client?: string })[];
  /** Problèmes de la scène avec ces choix (validation). */
  probleme?: (c: ContexteRegles) => Omit<Probleme, "regle">[];
  /** Ne dépend que des valeurs par défaut de la scène (évalué une fois, pas par combinaison). */
  surDefauts?: (scene: ConfigScene) => Omit<Probleme, "regle">[];
  /** Une variante qui fait apparaître ce problème est grisée chez le client. */
  bloqueVariante?: boolean;
  /** Phrase courte montrée au client sous un groupe d'options grisées par cette règle (jamais d'identifiant). */
  phraseClient: string;
}

// ------------------------------------------------------------------ outils

const deType = (c: ContexteRegles, ...t: Module["type"][]) => c.actifs.map((a) => a.module).filter((m) => t.includes(m.type));
const offert = (s: ConfigScene, k: CleStyle) => !!s.styles?.[k];
const valeur = (c: ContexteRegles, k: CleStyle) => (offert(c.scene, k) ? c.choix.styles?.[k] ?? c.scene.styles![k]!.defaut : undefined);
const nomValeur = (k: CleStyle, v: string) => STYLES[k].valeurs.find((x) => x.cle === v)?.nom ?? v;

/** Combinaisons format × pose impossibles dans les valeurs PAR DÉFAUT (validation, `style.offrir`). */
export function erreursCeramique(styles: Partial<Record<CleStyle, { defaut: string } | undefined>> | undefined): string[] {
  const out: string[] = [];
  for (const [surface, k] of Object.entries(CLES_CERAMIQUE)) {
    const m = messageCombinaison(styles?.[k.format]?.defaut, styles?.[k.pose]?.defaut);
    const nom = ({ dosseret: "dosseret", plancher: "plancher", ceramiqueDouche: "mur de douche", plancherDouche: "sol de la douche" } as Record<string, string>)[surface] ?? surface;
    if (m) out.push(`Céramique du ${nom} : ${m}`);
  }
  return out;
}

function coinsActifs(c: ContexteRegles): ModuleCoin[] {
  return deType(c, "armoireCoin") as unknown as ModuleCoin[];
}

// ------------------------------------------------------------------ aménagements intérieurs (F3)

export type GenreArmoire = "bas" | "haut" | "colonne";
const NOMS_GENRES_ARMOIRE: Record<GenreArmoire, string> = { bas: "une armoire du bas", haut: "une armoire du haut", colonne: "une colonne (garde-manger)" };

/** Exigences d'un aménagement (déclaratives) : genres d'armoire, largeur [min, max], hauteur et profondeur minimales (po). */
export interface ExigenceAmenagement {
  genres: GenreArmoire[];
  largeur?: [number, number];
  hauteurMin?: number;
  profondeurMin?: number;
  /** Demande le tiroir du haut d'une armoire du bas. */
  tiroirHaut?: boolean;
}

export const EXIGENCES_AMENAGEMENTS: Record<CleAmenagement, ExigenceAmenagement> = {
  poubelle2: { genres: ["bas"], largeur: [15, 24], hauteurMin: 28, profondeurMin: 20 },
  poubelle3: { genres: ["bas"], largeur: [18, 24], hauteurMin: 28, profondeurMin: 20 },
  tiroirsAnglaise: { genres: ["bas"], largeur: [12, 36], profondeurMin: 18 },
  rangeEpices: { genres: ["bas", "colonne"], largeur: [5, 12], profondeurMin: 18 },
  separateurs: { genres: ["bas", "haut"], largeur: [9, 24] },
  ustensiles: { genres: ["bas"], largeur: [15, 36], tiroirHaut: true },
  couteaux: { genres: ["bas"], largeur: [12, 36], tiroirHaut: true },
  casseroles: { genres: ["bas"], largeur: [24, 36], hauteurMin: 28, profondeurMin: 20 },
  gardeManger: { genres: ["colonne"], largeur: [15, 36], hauteurMin: 60, profondeurMin: 18 },
  mixerLift: { genres: ["bas"], largeur: [15, 24], hauteurMin: 30, profondeurMin: 21 },
  eclairage: { genres: ["haut", "colonne"] },
};

/** Armoire qui peut recevoir des aménagements : mesures de sa caisse principale. */
export interface ArmoireAmenageable {
  module: string;
  type: Module["type"];
  genre: GenreArmoire;
  largeur: number;
  hauteur: number;
  profondeur: number;
  /** Tiroir du haut d'origine (avant les aménagements). */
  tiroirHaut: boolean;
  /** Aménagements en vigueur (choix du client, sinon le plan). */
  actuels: CleAmenagement[];
  /** Aménagements posés dans le plan. */
  plan: CleAmenagement[];
}

const fr1 = (n: number) => String(Math.round(n * 10) / 10).replace(".", ",");

/** Libellé lisible d'une armoire, sans identifiant : « armoire du bas de 15 po ». */
export function libelleArmoire(a: Pick<ArmoireAmenageable, "genre" | "largeur">): string {
  return `${a.genre === "bas" ? "armoire du bas" : a.genre === "haut" ? "armoire du haut" : "colonne"} de ${fr1(a.largeur)} po`;
}

/** Raison pour laquelle un aménagement ne va pas dans cette armoire (null = possible). Sans identifiant. */
export function raisonAmenagement(a: Pick<ArmoireAmenageable, "genre" | "largeur" | "hauteur" | "profondeur" | "tiroirHaut">, cle: CleAmenagement): string | null {
  const x = EXIGENCES_AMENAGEMENTS[cle];
  if (!x.genres.includes(a.genre)) return `Se fait dans ${x.genres.map((g) => NOMS_GENRES_ARMOIRE[g]).join(" ou ")}.`;
  if (x.largeur && (a.largeur < x.largeur[0] - 0.01 || a.largeur > x.largeur[1] + 0.01)) return `Demande une armoire de ${x.largeur[0]} à ${x.largeur[1]} po de large (celle-ci fait ${fr1(a.largeur)} po).`;
  if (x.hauteurMin && a.hauteur < x.hauteurMin - 0.01) return `Demande une armoire d'au moins ${x.hauteurMin} po de haut (celle-ci fait ${fr1(a.hauteur)} po).`;
  if (x.profondeurMin && a.profondeur < x.profondeurMin - 0.01) return `Demande une armoire d'au moins ${x.profondeurMin} po de profondeur (celle-ci fait ${fr1(a.profondeur)} po).`;
  if (x.tiroirHaut && !a.tiroirHaut) return "Demande un tiroir en haut de l'armoire.";
  return null;
}

/** Armoires de la scène (avec ces choix) qui peuvent recevoir des aménagements. */
export function armoiresAmenageables(scene: ConfigScene, choixPartiel?: Partial<Choix> | null, boitesDonnees?: Boite[]): ArmoireAmenageable[] {
  const choix = completerChoix(scene, choixPartiel);
  let boites: Boite[];
  try { boites = boitesDonnees ?? construireBoites(scene, choix); } catch { return []; }
  const parModule = new Map<string, Boite[]>();
  for (const b of boites) if (b.module) parModule.set(b.module, [...(parModule.get(b.module) ?? []), b]);
  const out: ArmoireAmenageable[] = [];
  const vus = new Set<string>();
  for (const a of modulesActifs(scene, choix)) {
    if (!(TYPES_AVEC_AMENAGEMENTS as readonly string[]).includes(a.module.type)) continue;
    const id = a.module.id ?? a.chemin;
    if (vus.has(id)) continue;
    vus.add(id);
    const b = caissePrincipale(parModule.get(id) ?? []);
    if (!b || b.ilot) continue;
    const genre: GenreArmoire = b.k === "caisson" ? "bas" : b.k === "haut" ? "haut" : "colonne";
    const lng = b.face?.[0] === "x" ? b.d : b.w, prof = b.face?.[0] === "x" ? b.w : b.d;
    const plan = normaliserAmenagements((a.module as { amenagements?: string[] }).amenagements ?? []);
    const tiroirModule = (a.module as { tiroir?: boolean }).tiroir;
    out.push({
      module: id, type: a.module.type, genre, largeur: lng, hauteur: b.h, profondeur: prof,
      tiroirHaut: genre === "bas" && (tiroirModule ?? b.h <= 36),
      actuels: normaliserAmenagements(choix.amenagements?.[id] ?? plan), plan,
    });
  }
  return out;
}

type InterditBrut = Omit<Interdit, "regle" | "client" | "groupeClient"> & { client?: string };

/** Douches actives : longueur du côté ouvert (L) et profondeur (D), en po. */
function douchesActives(c: ContexteRegles): { id: string; L: number; D: number }[] {
  return deType(c, "douche").map((m) => {
    const d = m as Extract<Module, { type: "douche" }>;
    const r = repereLibre(d.x, d.y, d.w, d.d, d.face ?? "y+");
    return { id: d.id ?? "douche", L: r.L, D: r.D };
  });
}

/** Vanités-meubles actives et la place libre le long de leur mur (po), pour la largeur choisie. */
function vanitesActives(c: ContexteRegles): { id: string; plan: number; place: number }[] {
  const murs = new Map(tousLesMurs(c.scene).map((m) => [m.id, m]));
  const actifsSansLargeur = modulesActifs(c.scene, { ...c.choix, styles: { ...c.choix.styles, largeurVanite: "origine" } }).map((a) => a.module);
  return actifsSansLargeur.filter((m) => m.type === "vanite" && m.meuble).map((m) => {
    const v = m as Extract<Module, { type: "vanite" }> & { mur?: string; de?: number; a?: number };
    const plan = largeurVaniteEffective(m, { largeurVanite: "origine" });
    if (typeof v.mur !== "string" || typeof v.de !== "number" || typeof v.a !== "number") return { id: v.id ?? "vanite", plan, place: Infinity };
    const mur = murs.get(v.mur);
    if (!mur) return { id: v.id ?? "vanite", plan, place: Infinity };
    const L = Math.hypot(mur.a[0] - mur.de[0], mur.a[1] - mur.de[1]);
    const c0 = (v.de + v.a) / 2;
    // obstacles sur le même mur : autres modules au sol, portes et passages
    let g = 0, d = L;
    for (const o of actifsSansLargeur) {
      const x = o as { mur?: string; de?: number; a?: number };
      if (o === m || x.mur !== v.mur || typeof x.de !== "number" || typeof x.a !== "number" || o.type === "accessoiresSdb" || o.type === "dosseret") continue;
      if (x.a <= c0) g = Math.max(g, x.a); else if (x.de >= c0) d = Math.min(d, x.de);
    }
    for (const ov of mur.ouvertures ?? []) {
      if (ov.type === "fenetre") continue;
      if (ov.debut + ov.largeur <= c0) g = Math.max(g, ov.debut + ov.largeur); else if (ov.debut >= c0) d = Math.min(d, ov.debut);
    }
    return { id: v.id ?? "vanite", plan, place: 2 * Math.min(c0 - g, d - c0) };
  });
}

// ------------------------------------------------------------------ registre

export const REGLES: readonly Regle[] = [
  {
    id: "poignee-encastree",
    phraseClient: "Avec la prise encastrée, il n'y a pas de poignée à choisir.",
    genre: "faisabilite",
    titre: "Prise encastrée : pas de fini de poignée",
    description: "Avec la prise encastrée (sans quincaillerie), il n'y a pas de poignée : le fini des poignées ne se choisit pas.",
    interdits: (c) => (valeur(c, "formePoignees") === "encastree" && c.scene.finis.poignees
      ? [{ cible: "role", cle: "poignees", raison: "La prise encastrée n'a pas de quincaillerie : pas de fini de poignée à choisir." }]
      : []),
  },
  {
    id: "ceramique-format-pose",
    phraseClient: "Certaines poses ne vont pas avec ce format de carreau.",
    genre: "faisabilite",
    titre: "Format du carreau et pose",
    description: "Chevrons, point de Hongrie, vannerie et pose verticale demandent un carreau allongé (au moins 2 pour 1) ; un carreau carré se pose droit, décalé ou en diagonale ; une forme (hexagone, arabesque, écaille, penny) a sa propre pose.",
    interdits: (c) => {
      const out: (Omit<Interdit, "regle" | "client" | "groupeClient"> & { client?: string })[] = [];
      for (const k of Object.values(CLES_CERAMIQUE)) {
        const f = valeur(c, k.format);
        if (!f || f === "origine" || !offert(c.scene, k.pose)) continue;
        const permises = posesDuFormat(f);
        for (const v of STYLES[k.pose].valeurs) {
          if (v.cle === "origine" || permises.includes(v.cle as never)) continue;
          out.push({ cible: "style", cle: k.pose, valeur: v.cle, raison: messageCombinaison(f, v.cle) ?? "Pas possible avec ce format de carreau." });
        }
      }
      return out;
    },
    surDefauts: (s) => erreursCeramique(s.styles).map((message) => ({ niveau: "erreur", message })),
  },
  {
    id: "dosseret-hotte",
    phraseClient: "Certaines hauteurs ne s'appliquent pas à ce plan.",
    genre: "faisabilite",
    titre: "Hauteur du dosseret et hotte",
    description: "« Pleine hauteur derrière la hotte » demande une hotte dans le plan ; « jusqu'aux armoires du haut » demande des armoires du haut.",
    interdits: (c) => {
      if (!offert(c.scene, "hauteurDosseret")) return [];
      const out: (Omit<Interdit, "regle" | "client" | "groupeClient"> & { client?: string })[] = [];
      if (!deType(c, "hotteCheminee").length) out.push({ cible: "style", cle: "hauteurDosseret", valeur: "hotte", raison: "Il n'y a pas de hotte dans ce plan." });
      if (!deType(c, "armoireHaut").length) out.push({ cible: "style", cle: "hauteurDosseret", valeur: "armoires", raison: "Il n'y a pas d'armoires du haut au-dessus du dosseret dans ce plan." });
      return out;
    },
    probleme: (c) => (valeur(c, "hauteurDosseret") === "hotte" && !deType(c, "hotteCheminee").length
      ? [{ niveau: "avertissement", message: "Dosseret « pleine hauteur derrière la hotte » sans hotte dans le plan : il s'arrête sous les armoires." }]
      : []),
  },
  {
    id: "coin-carrousel-profondeur",
    phraseClient: "Ces armoires du bas ne sont pas assez profondes pour un carrousel.",
    genre: "faisabilite",
    titre: "Carrousel : deux bas de 24 po de profondeur",
    description: `Le carrousel (plateaux tournants) demande des armoires du bas d'au moins ${COIN.profondeurCarrousel} po de profondeur et ${COIN.carrouselMin} po sur chaque mur ; la porte en diagonale demande la profondeur plus 8 po sur chaque mur.`,
    probleme: (c) => {
      const out: Omit<Probleme, "regle">[] = [];
      const murs = new Map(tousLesMurs(c.scene).map((m) => [m.id, m]));
      for (const m of coinsActifs(c)) {
        let r;
        try { r = resoudreCoin(m, murs, c.scene.plafond); } catch { continue; } // erreur de placement : signalée par le build
        const raison = raisonTypeImpossible(r, m.coin);
        if (raison) out.push({ niveau: "erreur", message: `Armoire de coin « ${m.id ?? "coin"} » : ${raison}` });
        // les rangées voisines doivent avoir la même profondeur (comptoir continu)
        if (r.niveau === "bas") {
          for (const v of c.actifs.map((a) => a.module as ModuleMural).filter((x) => x.type === "armoireBas" && (x.mur === m.mur || x.mur === m.murCoin))) {
            const mur = murs.get(v.mur!);
            if (!mur || typeof v.de !== "number" || typeof v.a !== "number") continue;
            const bout = Math.min(distanceAuCoin(mur, r.cadre, v.de), distanceAuCoin(mur, r.cadre, v.a));
            const L = v.mur === m.mur ? r.LA : r.LB;
            if (Math.abs(bout - L) > 1.5 && Math.abs(bout) > 1.5) continue; // pas collée au coin
            const p = v.profondeur ?? COIN.profondeurBas;
            if (m.coin === "carrousel" && p < COIN.profondeurCarrousel - 0.01) out.push({ niveau: "erreur", message: `Armoire de coin « ${m.id ?? "coin"} » : le carrousel demande des bas de ${COIN.profondeurCarrousel} po de chaque côté ; « ${v.id ?? v.type} » n'a que ${p} po.` });
          }
        }
      }
      return out;
    },
  },
  {
    id: "coin-type",
    phraseClient: "Ces coins demandent plus d'espace le long du mur.",
    genre: "faisabilite",
    titre: "Type d'armoire de coin selon l'emprise",
    description: "Le carrousel et la diagonale demandent une armoire en L dans le coin ; un coin aveugle posé seul (bout caché derrière l'autre rangée) reste un aveugle.",
    interdits: (c) => {
      const out: (Omit<Interdit, "regle" | "client" | "groupeClient"> & { client?: string })[] = [];
      const murs = new Map(tousLesMurs(c.scene).map((m) => [m.id, m]));
      for (const k of ["typeCoinBas", "typeCoinHaut"] as const) {
        if (!offert(c.scene, k)) continue;
        const niveau = k === "typeCoinBas" ? "bas" : "haut";
        const coins = coinsActifs(c).filter((m) => niveauDe(m) === niveau);
        for (const v of STYLES[k].valeurs) {
          const t = typeDeValeur(v.cle);
          if (!t) continue;
          if (!coins.length) { out.push({ cible: "style", cle: k, valeur: v.cle, raison: `Il n'y a pas d'armoire de coin ${niveau === "bas" ? "du bas" : "du haut"} dans ce plan.` }); continue; }
          for (const m of coins) {
            let r;
            try { r = resoudreCoin(m, murs, c.scene.plafond); } catch { continue; }
            const raison = raisonTypeImpossible(r, t.type);
            if (raison) {
              const phrase = `${raison.charAt(0).toUpperCase()}${raison.slice(1)}`;
              out.push({ cible: "style", cle: k, valeur: v.cle, raison: `${coins.length > 1 ? `Coin « ${m.id ?? "coin"} » : ` : ""}${phrase}`, client: phrase });
              break;
            }
          }
        }
      }
      return out;
    },
  },
  {
    id: "coin-non-resolu",
    phraseClient: "Ce coin demande une armoire de coin.",
    genre: "faisabilite",
    titre: "Coin mal résolu (poignées qui se cognent, porte bloquée)",
    description: `Quand deux rangées se rencontrent dans un coin sans armoire de coin, la rangée qui bute sur l'autre doit commencer à ${COIN.remplissage} po au moins de sa face (panneau de remplissage), sinon les poignées se cognent et la porte bute ; mieux : une armoire de coin (opération coin.poser).`,
    probleme: (c) => {
      const out: Omit<Probleme, "regle">[] = [];
      const murs = tousLesMurs(c.scene);
      const coins = coinsActifs(c).map((m) => ({ mur: m.mur, murCoin: m.murCoin, niveau: niveauDe(m) }));
      for (const d of detecterCoins(murs, c.actifs.map((a) => a.module as ModuleMural), coins)) if (d.probleme) out.push({ niveau: "avertissement", message: d.probleme });
      for (const m of coinsActifs(c)) {
        if (m.coin === "aveugle" && (m.remplissage ?? COIN.remplissage) < COIN.remplissage - 0.01) {
          out.push({ niveau: "avertissement", message: `Armoire de coin « ${m.id ?? "coin"} » : remplissage de ${m.remplissage} po ; il faut ${COIN.remplissage} po pour que les poignées ne se cognent pas et que la porte s'ouvre au complet.` });
        }
      }
      return out;
    },
  },
  {
    id: "porte-vitree-haut",
    phraseClient: "Les portes vitrées se font seulement en haut.",
    genre: "faisabilite",
    titre: "Porte vitrée seulement en haut",
    description: "Les portes vitrées se font sur les armoires du haut, les colonnes et les buffets ; pas sur les armoires du bas (coups de pied, vaisselle lourde).",
    bloqueVariante: true,
    probleme: (c) => deType(c, "armoireBas").filter((m) => (m as { vitree?: boolean }).vitree)
      .map((m) => ({ niveau: "erreur" as const, message: `« ${m.id ?? "armoire du bas"} » : porte vitrée seulement sur les armoires du haut.` })),
  },
  {
    id: "ilot-tabourets",
    phraseClient: "Des tabourets demandent un comptoir qui dépasse d'au moins 10 po.",
    genre: "securite",
    titre: "Tabourets : porte-à-faux de l'îlot",
    description: "Des tabourets demandent un porte-à-faux d'au moins 10 po (genoux) du côté où on s'assoit ; un îlot sans porte-à-faux (ou avec des caissons des deux côtés) ne reçoit pas de tabourets.",
    bloqueVariante: true,
    probleme: (c) => {
      if (!deType(c, "tabourets").length) return [];
      const out: Omit<Probleme, "regle">[] = [];
      for (const i of deType(c, "ilot", "peninsule")) {
        const r = i as { id?: string; debord?: number; doubleFace?: number };
        const debord = r.doubleFace ? 0 : r.debord ?? 17;
        if (debord < 10) out.push({ niveau: "avertissement", message: `« ${r.id ?? i.type} » : ${debord ? `porte-à-faux de ${debord} po` : "aucun porte-à-faux"} ; pas de tabourets (10 po au moins pour les genoux).` });
      }
      return out;
    },
  },
  {
    id: "plaque-hotte",
    phraseClient: "Une plaque de cuisson demande une hotte au-dessus.",
    genre: "securite",
    titre: "Plaque de cuisson : hotte requise",
    description: "Une plaque de cuisson (induction ou autre) ou une cuisinière demande une hotte au-dessus.",
    bloqueVariante: true,
    probleme: (c) => (deType(c, "plaqueEtFour", "cuisiniere").length && !deType(c, "hotteCheminee", "hotteEncastree", "microHotte").length
      ? [{ niveau: "avertissement", message: "Plaque de cuisson ou cuisinière sans hotte dans le plan : une hotte est requise au-dessus (hotteEncastree sous une armoire, microHotte ou hotteCheminee)." }]
      : []),
  },
  {
    id: "hauteur-cuisson",
    phraseClient: "Rien ne se place trop près de la cuisson.",
    genre: "securite",
    titre: "Dégagement au-dessus de la cuisson",
    description: "Au-dessus d'une cuisinière ou d'une plaque : la hotte à 28 à 36 po (usuel 30) ; une armoire du haut se raccourcit d'elle-même (son bas = dessus de la hotte) ; rien d'autre plus bas ; aucune armoire au-dessus d'une hotte cheminée.",
    probleme: (c) => problemesHauteurCuisson(c),
  },
  {
    id: "tiroir-sous-evier",
    phraseClient: "Sous l'évier, des portes seulement (la plomberie prend la place).",
    genre: "faisabilite",
    titre: "Pas de tiroir sous l'évier",
    description: "L'armoire sous un évier (cuve, évier tablier, évier atelier) n'a jamais de tiroir : la plomberie et le siphon prennent la place. Portes seulement ; le moteur les dessine ainsi.",
    probleme: (c) => {
      let boites: Boite[];
      try { boites = construireBoites(c.scene, c.choix); } catch { return []; }
      const sous = new Set(boites.filter((b) => b.sousEvier && b.module).map((b) => b.module!));
      return c.actifs.filter((a) => sous.has(a.module.id ?? a.chemin) && a.module.type === "armoireBas" && ((a.module as { tiroirs?: number }).tiroirs || (a.module as { tiroir?: boolean }).tiroir === true))
        .map((a) => ({ niveau: "erreur" as const, message: `« ${a.module.id ?? a.chemin} » est sous l'évier : pas de tiroir (plomberie), portes seulement. Correction : retirer « ${(a.module as { tiroirs?: number }).tiroirs ? "tiroirs" : "tiroir"} » de ce module (element.modifier avec null).` }));
    },
  },
  {
    id: "coin-degagement",
    phraseClient: "Une armoire de coin demande un peu d'espace à côté d'un électroménager.",
    genre: "faisabilite",
    titre: "Coin collé à un électroménager",
    description: "Un coin du bas (carrousel, aveugle, diagonale) collé à une cuisinière, un lave-vaisselle ou un frigo : la porte du coin et la poignée de l'appareil se cognent ; il faut un remplissage de 3 po (coin.poser le pose).",
    probleme: (c) => problemesCoinElectro(c),
  },
  {
    id: "cannele-vitre",
    phraseClient: "Le cannelé ne se fait pas en porte vitrée.",
    genre: "gout",
    titre: "Style cannelé pas en vitré",
    description: "Le style cannelé ne se fait pas en porte vitrée : s'il y a des portes vitrées dans une zone, le cannelé n'y est pas offert.",
    interdits: (c) => {
      const out: (Omit<Interdit, "regle" | "client" | "groupeClient"> & { client?: string })[] = [];
      let boites;
      try { boites = construireBoites(c.scene, c.choix); } catch { return []; }
      const vitre = { haut: false, bas: false, ilot: false };
      for (const b of boites) {
        if (!b.vitree || b.sansPortes) continue;
        if (b.ilot) vitre.ilot = true; else if (b.k === "haut" || b.k === "colonne") vitre.haut = true; else vitre.bas = true;
      }
      const raison = (z: string) => `Le style cannelé ne se fait pas en porte vitrée (portes vitrées ${z}).`;
      if (vitre.haut || vitre.bas || vitre.ilot) out.push({ cible: "style", cle: "styleArmoires", valeur: "rainure", raison: raison(vitre.haut ? "en haut" : vitre.bas ? "en bas" : "à l'îlot") });
      if (vitre.haut) out.push({ cible: "style", cle: "styleArmoiresHaut", valeur: "rainure", raison: raison("en haut") });
      if (vitre.bas) out.push({ cible: "style", cle: "styleArmoiresBas", valeur: "rainure", raison: raison("en bas") });
      if (vitre.ilot) out.push({ cible: "style", cle: "styleArmoiresIlot", valeur: "rainure", raison: raison("à l'îlot") });
      return out.filter((x) => offert(c.scene, x.cle as CleStyle));
    },
  },
  {
    id: "amenagement-armoire",
    phraseClient: "Certains aménagements ne vont pas dans cette armoire.",
    genre: "faisabilite",
    titre: "Aménagement intérieur selon l'armoire",
    description: "Chaque aménagement demande un genre d'armoire et des mesures : poubelle 2 bacs 15 à 24 po (3 bacs 18 à 24), tiroirs à l'anglaise 12 à 36, range-épices 5 à 12, séparateurs 9 à 24 (bas ou haut), ustensiles 15 à 36 et couteaux 12 à 36 (tiroir du haut), casseroles 24 à 36, garde-manger : colonne de 15 à 36 po et 60 po de haut, mélangeur qui se lève 15 à 24 po et 21 po de profondeur, éclairage intérieur : haut ou colonne.",
    interdits: (c) => {
      if (!c.scene.amenagements) return [];
      const out: (Omit<Interdit, "regle" | "client" | "groupeClient"> & { client?: string })[] = [];
      for (const a of armoiresAmenageables(c.scene, c.choix)) {
        for (const k of CLES_AMENAGEMENTS) {
          const raison = raisonAmenagement(a, k);
          if (raison) out.push({ cible: "amenagement", cle: a.module, valeur: k, raison: `« ${a.module} » (${libelleArmoire(a)}) : ${raison}`, client: raison });
        }
      }
      return out;
    },
    probleme: (c) => {
      const out: Omit<Probleme, "regle">[] = [];
      const present = Object.values(c.choix.amenagements ?? {}).some((l) => l.length) || c.actifs.some((a) => ((a.module as { amenagements?: unknown[] }).amenagements?.length ?? 0) > 0);
      if (!present) return out;
      for (const a of armoiresAmenageables(c.scene, c.choix)) {
        for (const k of a.actuels) {
          const raison = raisonAmenagement(a, k);
          if (raison) out.push({ niveau: "erreur", message: `« ${a.module} » (${libelleArmoire(a)}) : ${DEF_AMENAGEMENT[k].nom.toLowerCase()} impossible. ${raison}` });
        }
      }
      return out;
    },
  },
  // ---------------------------------------------------------------- salle de bain (C7)
  {
    id: "sdb-sans-seuil-drain",
    phraseClient: "Une douche sans seuil demande un drain linéaire.",
    genre: "faisabilite",
    titre: "Douche sans seuil : drain linéaire",
    description: "Une douche de plain-pied (sans seuil) se fait avec un drain linéaire (une seule pente vers le drain) ; un drain central demande un seuil pour retenir l'eau.",
    interdits: (c) => {
      if (!deType(c, "douche").length) return [];
      const out: InterditBrut[] = [];
      if (offert(c.scene, "drainDouche") && valeur(c, "entreeDouche") === "sansSeuil") out.push({ cible: "style", cle: "drainDouche", valeur: "central", raison: "Une douche sans seuil demande un drain linéaire." });
      if (offert(c.scene, "entreeDouche") && valeur(c, "drainDouche") === "central") out.push({ cible: "style", cle: "entreeDouche", valeur: "sansSeuil", raison: "Un drain central demande un seuil ; choisissez d'abord un drain linéaire." });
      return out;
    },
    surDefauts: (s) => (valeurSdb(s, null, "entreeDouche") === "sansSeuil" && !estDrainLineaire(valeurSdb(s, null, "drainDouche"))
      ? [{ niveau: "erreur", message: "Douche sans seuil avec un drain central par défaut : choisir un drain linéaire." }] : []),
  },
  {
    id: "sdb-grand-carreau-drain",
    phraseClient: "Un grand carreau au plancher de douche demande un drain linéaire.",
    genre: "faisabilite",
    titre: "Plancher de douche en grand carreau : drain linéaire",
    description: "Un carreau de 12 x 24 po ne suit pas une pente vers un drain central (quatre pentes) ; il demande un drain linéaire (une seule pente). Mosaïque, hexagone, penny et 4 x 4 vont avec les deux.",
    interdits: (c) => {
      if (!deType(c, "douche").length) return [];
      const out: InterditBrut[] = [];
      const grand = (v?: string) => v === "12x24" || v === "24x48";
      if (offert(c.scene, "formatPlancherDouche") && valeur(c, "drainDouche") === "central") {
        for (const v of STYLES.formatPlancherDouche.valeurs) if (grand(v.cle)) out.push({ cible: "style", cle: "formatPlancherDouche", valeur: v.cle, raison: "Un grand carreau ne suit pas les quatre pentes d'un drain central." });
      }
      if (offert(c.scene, "drainDouche") && grand(valeur(c, "formatPlancherDouche"))) out.push({ cible: "style", cle: "drainDouche", valeur: "central", raison: "Le grand carreau du plancher de douche demande un drain linéaire." });
      return out;
    },
  },
  {
    id: "sdb-vanite-double",
    phraseClient: "Une vanité double demande au moins 60 po de largeur.",
    genre: "faisabilite",
    titre: "Vanité double : 60 po au moins",
    description: `Deux vasques demandent une vanité d'au moins ${LARGEUR_MIN_DOUBLE} po (environ 30 po par personne) ; la largeur choisie doit aussi entrer dans la place libre le long du mur.`,
    interdits: (c) => {
      const vanites = vanitesActives(c);
      if (!vanites.length) return [];
      const out: InterditBrut[] = [];
      const largeur = valeur(c, "largeurVanite") ?? "origine";
      const effective = (v: string, plan: number) => (v === "origine" ? plan : Number(v));
      if (offert(c.scene, "typeVanite") && vanites.some((x) => effective(largeur, x.plan) < LARGEUR_MIN_DOUBLE)) {
        out.push({ cible: "style", cle: "typeVanite", valeur: "double", raison: `Une vanité double demande au moins ${LARGEUR_MIN_DOUBLE} po ; choisissez d'abord une vanité plus large.` });
      }
      if (offert(c.scene, "largeurVanite")) {
        const double = valeur(c, "typeVanite") === "double";
        for (const v of STYLES.largeurVanite.valeurs) {
          for (const x of vanites) {
            const w = effective(v.cle, x.plan);
            if (double && w < LARGEUR_MIN_DOUBLE) { out.push({ cible: "style", cle: "largeurVanite", valeur: v.cle, raison: `Trop étroite pour deux vasques (${LARGEUR_MIN_DOUBLE} po au moins).` }); break; }
            if (v.cle !== "origine" && w > x.place + 0.5) { out.push({ cible: "style", cle: "largeurVanite", valeur: v.cle, raison: `Pas assez de place le long du mur (${Math.floor(x.place)} po libres).`, client: "Pas assez de place le long du mur." }); break; }
          }
        }
      }
      return out;
    },
    probleme: (c) => vanitesActives(c).filter((x) => {
      const l = valeur(c, "largeurVanite") ?? "origine";
      return valeur(c, "typeVanite") === "double" && (l === "origine" ? x.plan : Number(l)) < LARGEUR_MIN_DOUBLE;
    })
      .map((x) => ({ niveau: "erreur" as const, message: `Vanité « ${x.id} » : double, mais moins de ${LARGEUR_MIN_DOUBLE} po de large.` })),
  },
  {
    id: "sdb-porte-coulissante",
    phraseClient: "Ces portes demandent une douche plus large.",
    genre: "faisabilite",
    titre: "Portes coulissantes : 44 po d'ouverture",
    description: "Deux panneaux coulissants demandent une ouverture d'au moins 44 po (sinon le passage est trop étroit).",
    interdits: (c) => (offert(c.scene, "porteDouche") && douchesActives(c).some((d) => d.L < 45)
      ? [{ cible: "style", cle: "porteDouche", valeur: "coulissante", raison: "L'ouverture de la douche est trop étroite pour deux panneaux coulissants (44 po au moins)." }] : []),
  },
  {
    id: "sdb-banc-profondeur",
    phraseClient: "Ce banc ne laisse pas assez de place dans la douche.",
    genre: "faisabilite",
    titre: "Banc de douche : profondeur",
    description: "Un banc encastré ou flottant (15 po) demande une douche d'au moins 36 po de profondeur et 42 po de largeur ; le siège de coin va partout.",
    interdits: (c) => (offert(c.scene, "bancDouche") && douchesActives(c).some((d) => d.D < 35.5 || d.L < 42)
      ? (["encastre", "flottant"] as const).map((v) => ({ cible: "style" as const, cle: "bancDouche", valeur: v, raison: "La douche est trop petite pour un banc de 15 po ; le siège de coin est possible." })) : []),
  },
  {
    id: "sdb-walk-in",
    phraseClient: "Sans vitre, l'eau sortirait de la douche.",
    genre: "gout",
    titre: "Douche sans vitre : assez grande",
    description: "Une douche sans vitre (walk-in) demande au moins 60 po de long et 36 po de profondeur, sinon l'eau éclabousse la pièce.",
    interdits: (c) => (offert(c.scene, "porteDouche") && douchesActives(c).some((d) => d.L < 59.5 || d.D < 35.5)
      ? [{ cible: "style", cle: "porteDouche", valeur: "sansPorte", raison: "La douche est trop petite pour rester sans vitre (60 x 36 po au moins)." }] : []),
  },
  // éclairage sous et dans les armoires (lot 3) : scene/regles-eclairage.ts
  ...REGLES_ECLAIRAGE,
  // mobilier (scene/regles-mobilier.ts) : nombre de tabourets / suspensions selon la longueur du comptoir
  ...REGLES_MOBILIER,
  // moulures (scene/moulures.ts) : selon le plan, couronne jusqu'au plafond sous 18 po
  ...REGLES_MOULURES,
  {
    id: "evier-largeur",
    phraseClient: "Ce type d'évier ne va pas dans cette armoire.",
    genre: "faisabilite",
    titre: "Évier à tablier ou double : largeur de l'armoire",
    description: "Un évier à tablier demande une armoire d'évier d'au moins 33 po (cuve de 30 à 33 po ; dans une armoire plus large, des montants pleins ferment les côtés) ; un évier double, une armoire d'au moins 30 po (33 po recommandés).",
    interdits: (c) => {
      if (!offert(c.scene, "typeEvier")) return [];
      const eviers = deType(c, "evier");
      if (!eviers.length) return [];
      const out: (Omit<Interdit, "regle" | "client" | "groupeClient"> & { client?: string })[] = [];
      const largeur = Math.min(...eviers.map((e) => largeurModule(e)));
      if (largeur < 32.5) out.push({ cible: "style", cle: "typeEvier", valeur: "tablier", raison: `L'évier à tablier demande une armoire d'évier d'au moins 33 po ; celle de ce plan fait ${arrondi(largeur)} po.` });
      if (largeur < 29.5) out.push({ cible: "style", cle: "typeEvier", valeur: "double", raison: `L'évier double demande une armoire d'au moins 30 po ; celle de ce plan fait ${arrondi(largeur)} po.` });
      return out;
    },
  },
  {
    id: "evier-tablier-pose",
    phraseClient: "Un évier à tablier se pose toujours sous le comptoir.",
    genre: "faisabilite",
    titre: "Évier à tablier : pose sous le comptoir",
    description: "Un évier à tablier a sa façade apparente et se pose sous le comptoir : la pose à rebord ne s'applique pas.",
    interdits: (c) => (valeur(c, "typeEvier") === "tablier" && offert(c.scene, "poseEvier")
      ? [{ cible: "style", cle: "poseEvier", valeur: "rebord", raison: "Un évier à tablier se pose sous le comptoir, pas à rebord." }]
      : []),
  },
  {
    id: "robinet-degagement",
    phraseClient: "Ce robinet est trop haut pour l'armoire au-dessus de l'évier.",
    genre: "faisabilite",
    titre: "Robinet : dégagement sous une armoire du haut",
    description: "Un robinet doit passer sous l'armoire du haut posée au-dessus de l'évier, avec 2 po de jeu (commercial à ressort : environ 24 po au-dessus du comptoir).",
    interdits: (c) => {
      if (!offert(c.scene, "styleRobinet")) return [];
      const libre = degagementEvier(c);
      if (libre === null) return [];
      return STYLES_ROBINET.filter((r) => HAUTEUR_ROBINET[r.cle] + 2 > libre).map((r) => ({
        cible: "style" as const, cle: "styleRobinet", valeur: r.cle,
        raison: `Le robinet ${r.nom.toLowerCase()} fait environ ${HAUTEUR_ROBINET[r.cle]} po ; il n'y a que ${arrondi(libre)} po sous l'armoire au-dessus de l'évier.`,
      }));
    },
  },
  {
    id: "electros-panneau",
    phraseClient: "Le panneau intégré demande un frigo encastré ou un lave-vaisselle.",
    genre: "faisabilite",
    titre: "Panneau intégré : frigo encastré ou lave-vaisselle",
    description: "Le panneau intégré habille le frigo encastré et le lave-vaisselle comme les armoires (poignées assorties, aucun fini d'électroménager visible) ; la cuisinière reste en inox. Sans frigo encastré ni lave-vaisselle dans le plan, il ne s'applique pas.",
    interdits: (c) => (offert(c.scene, "finiElectros") && !deType(c, "frigoEncastre", "laveVaisselle").length
      ? [{ cible: "style", cle: "finiElectros", valeur: "panneauIntegre", raison: "Il n'y a ni frigo encastré ni lave-vaisselle dans ce plan." }]
      : []),
  },
  {
    id: "frigo-integre",
    phraseClient: "Le frigo intégré demande un frigo encastré.",
    genre: "faisabilite",
    titre: "Frigo intégré : frigo encastré",
    description: "Les panneaux d'armoire du frigo s'installent sur un frigo encastré seulement.",
    interdits: (c) => (offert(c.scene, "frigoIntegre") && !deType(c, "frigoEncastre").length
      ? [{ cible: "style", cle: "frigoIntegre", valeur: "oui", raison: "Il n'y a pas de frigo encastré dans ce plan." }]
      : []),
  },
  {
    id: "lave-vaisselle-integre",
    phraseClient: "Le lave-vaisselle intégré demande un lave-vaisselle dans le plan.",
    genre: "faisabilite",
    titre: "Lave-vaisselle intégré : lave-vaisselle",
    description: "Le lave-vaisselle habillé comme les armoires demande un lave-vaisselle dans le plan.",
    interdits: (c) => (offert(c.scene, "laveVaisselleIntegre") && !deType(c, "laveVaisselle").length
      ? [{ cible: "style", cle: "laveVaisselleIntegre", valeur: "oui", raison: "Il n'y a pas de lave-vaisselle dans ce plan." }]
      : []),
  },
  // gadgets de cuisine (scene/gadgets.ts)
  ...REGLES_GADGETS,
];

const arrondi = (n: number) => Math.round(n * 10) / 10;
/** Largeur d'un module (le long du mur, ou w d'un module libre). */
function largeurModule(m: Module): number {
  const r = m as { de?: number; a?: number; w?: number; d?: number; face?: string };
  if (typeof r.de === "number" && typeof r.a === "number") return r.a - r.de;
  return r.face === "x+" || r.face === "x-" ? r.d ?? 0 : r.w ?? 0;
}
/** Dégagement (po) entre le comptoir et l'armoire du haut la plus basse au-dessus d'un évier ; null : rien au-dessus. */
function degagementEvier(c: ContexteRegles): number | null {
  let min: number | null = null;
  for (const e of deType(c, "evier") as { mur?: string; de?: number; a?: number }[]) {
    if (typeof e.mur !== "string" || typeof e.de !== "number" || typeof e.a !== "number") continue;
    const centre = (e.de + e.a) / 2;
    for (const h of deType(c, "armoireHaut", "armoireJusquauComptoir") as { mur?: string; de?: number; a?: number; z?: number; type: string }[]) {
      if (h.mur !== e.mur || typeof h.de !== "number" || typeof h.a !== "number" || h.de > centre - 1 || h.a < centre + 1) continue;
      const z = h.z ?? (h.type === "armoireHaut" ? 54 : 36);
      const libre = z - 36;
      min = min === null ? libre : Math.min(min, libre);
    }
  }
  return min;
}

export const IDS_REGLES = REGLES.map((r) => r.id);
/** Règles qui peuvent être désactivées (goût seulement : jamais la faisabilité ni la sécurité). */
export const REGLES_DESACTIVABLES = REGLES.filter((r) => r.genre === "gout").map((r) => r.id);

/** Règles en vigueur pour une scène (les règles de goût désactivées par la scène sont retirées). */
export function reglesActives(scene: Pick<ConfigScene, "regles">): Regle[] {
  const off = new Set((scene.regles?.desactivees ?? []).filter((id) => REGLES_DESACTIVABLES.includes(id)));
  return REGLES.filter((r) => !off.has(r.id));
}

function contexte(scene: ConfigScene, choixPartiel?: Partial<Choix> | null): ContexteRegles {
  const choix = completerChoix(scene, choixPartiel);
  return { scene, choix, actifs: modulesActifs(scene, choix) };
}

// ------------------------------------------------------------------ évaluation

/**
 * Valeurs impossibles pour le client avec ces choix : styles et rôles grisés avec leur raison, variantes qui feraient
 * apparaître un problème bloquant (porte vitrée en bas, tabourets sans porte-à-faux, cuisson sans hotte).
 */
export function valeursInterdites(scene: ConfigScene, choixPartiel?: Partial<Choix> | null): Interdit[] {
  const c = contexte(scene, choixPartiel);
  const regles = reglesActives(scene);
  const out: Interdit[] = [];
  for (const r of regles) for (const i of r.interdits?.(c) ?? []) out.push({ regle: r.id, ...i, client: i.client ?? i.raison, groupeClient: r.phraseClient });
  // variantes : un problème bloquant qui n'existe pas avec les choix courants
  const bloquantes = regles.filter((r) => r.bloqueVariante && r.probleme);
  if (bloquantes.length) {
    const cles = (cx: ContexteRegles) => new Set(bloquantes.flatMap((r) => r.probleme!(cx).map((p) => `${r.id}|${p.message}`)));
    const avant = cles(c);
    for (const z of scene.zones.filter((x) => x.visibleClient && (x.variantes?.length ?? 0) > 1)) {
      for (const v of z.variantes ?? []) {
        if (v.id === c.choix.variantes[z.id]) continue;
        const cx = contexte(scene, { ...c.choix, variantes: { ...c.choix.variantes, [z.id]: v.id } });
        for (const r of bloquantes) {
          const p = r.probleme!(cx).find((x) => !avant.has(`${r.id}|${x.message}`));
          // client : la phrase de la règle (le message détaillé nomme les modules)
          if (p) { out.push({ regle: r.id, cible: "variante", cle: z.id, valeur: v.id, raison: p.message, client: r.phraseClient, groupeClient: r.phraseClient }); break; }
        }
      }
    }
  }
  return out;
}

/** Raison d'une valeur interdite (null : permise). `valeur` absente = la cible au complet. */
export function raisonInterdit(interdits: Interdit[], cible: Interdit["cible"], cle: string, valeur?: string): string | null {
  return interdits.find((i) => i.cible === cible && i.cle === cle && (i.valeur === undefined || i.valeur === valeur))?.raison ?? null;
}

/** Raison côté CLIENT d'une valeur interdite (précise, sans identifiant) et la phrase de son groupe ; null : permise. */
export function raisonClient(interdits: Interdit[], cible: Interdit["cible"], cle: string, valeur?: string): { precis: string; groupe: string } | null {
  const i = interdits.find((x) => x.cible === cible && x.cle === cle && (x.valeur === undefined || x.valeur === valeur));
  return i ? { precis: i.client, groupe: i.groupeClient } : null;
}

/** Problèmes d'une scène avec ces choix (validation d'une combinaison). Les règles « sur les défauts » ne sont pas ici. */
export function problemesChoix(scene: ConfigScene, choixPartiel?: Partial<Choix> | null): Probleme[] {
  const c = contexte(scene, choixPartiel);
  return reglesActives(scene).flatMap((r) => (r.probleme?.(c) ?? []).map((p) => ({ regle: r.id, ...p })));
}

/** Problèmes tenant aux valeurs par défaut de la scène (évalués une fois). */
export function problemesDefauts(scene: ConfigScene): Probleme[] {
  return reglesActives(scene).flatMap((r) => (r.surDefauts?.(scene) ?? []).map((p) => ({ regle: r.id, ...p })));
}

/**
 * Choix corrigés selon les règles (choix reçus du client, MCP) : un style à une valeur interdite revient au défaut de
 * la scène (ou à la valeur du registre) ; une pose impossible avec le format revient à « origine ». Variantes : gardées.
 */
export function corrigerChoix(scene: ConfigScene, choixPartiel?: Partial<Choix> | null): { choix: Choix; corrections: string[] } {
  let choix = completerChoix(scene, choixPartiel);
  const corrections: string[] = [];
  for (let tour = 0; tour < 3; tour++) {
    const interdits = valeursInterdites(scene, choix).filter((i) => i.cible === "style" && i.valeur !== undefined);
    let change = false;
    for (const i of interdits) {
      const k = i.cle as CleStyle;
      if (choix.styles?.[k] !== i.valeur) continue;
      const def = scene.styles?.[k]?.defaut;
      const repli = def && def !== i.valeur && !interdits.some((x) => x.cle === k && x.valeur === def) ? def : STYLES[k].defaut;
      choix = { ...choix, styles: { ...choix.styles, [k]: repli } };
      corrections.push(`${STYLES[k].titre} : « ${nomValeur(k, i.valeur!)} » remplacé par « ${nomValeur(k, repli)} » (${i.raison})`);
      change = true;
    }
    if (!change) break;
  }
  // aménagements : ceux qui ne vont pas dans l'armoire choisie sont retirés de son choix
  if (choix.amenagements && Object.keys(choix.amenagements).length) {
    const parId = new Map(armoiresAmenageables(scene, choix).map((a) => [a.module, a]));
    const am: Record<string, CleAmenagement[]> = {};
    for (const [id, liste] of Object.entries(choix.amenagements)) {
      const a = parId.get(id);
      if (!a) continue; // armoire absente avec ces choix : on n'en garde rien
      am[id] = liste.filter((k) => {
        const raison = estCleAmenagement(k) ? raisonAmenagement(a, k) : "inconnu";
        if (raison) corrections.push(`Aménagement « ${estCleAmenagement(k) ? DEF_AMENAGEMENT[k].nom : k} » retiré de « ${id} » (${raison})`);
        return !raison;
      });
    }
    choix = { ...choix, amenagements: am };
  }
  return { choix, corrections };
}

/** Liste lisible des règles (réglages, MCP). */
export function descriptionRegles(scene?: Pick<ConfigScene, "regles"> | null, desactivees?: string[]): { id: string; genre: GenreRegle; titre: string; description: string; active: boolean; desactivable: boolean }[] {
  const off = new Set(desactivees ?? scene?.regles?.desactivees ?? []);
  return REGLES.map((r) => ({ id: r.id, genre: r.genre, titre: r.titre, description: r.description, desactivable: r.genre === "gout", active: !(r.genre === "gout" && off.has(r.id)) }));
}

/** Choix par défaut d'une scène (raccourci pour les tests et la validation). */
export function problemesParDefaut(scene: ConfigScene): Probleme[] {
  return [...problemesDefauts(scene), ...problemesChoix(scene, choixParDefaut(scene))];
}

export type { RoleFini };

// ------------------------------------------------------------------ placement autour de la cuisson et des coins

const NON_OBSTACLES_CUISSON = new Set<string>(["dosseret", "luminaires", "tabourets", "evier", "table"]);
const frCuisson = (n: number) => (Math.round(n * 10) / 10).toLocaleString("fr-CA");

/** Objets trop bas au-dessus d'une cuisson, armoire au-dessus d'une hotte cheminée (erreurs, avec la correction). */
function problemesHauteurCuisson(c: ContexteRegles): Omit<Probleme, "regle">[] {
  const cuissons = c.actifs.filter((a) => (TYPES_CUISSON as readonly string[]).includes(a.module.type));
  if (!cuissons.length) return [];
  let boites: Boite[];
  try { boites = construireBoites(c.scene, c.choix); } catch { return []; }
  const typeDe = new Map(c.actifs.map((a) => [a.module.id ?? a.chemin, a.module]));
  const out: Omit<Probleme, "regle">[] = [];
  const vus = new Set<string>();
  for (const a of cuissons) {
    const id = a.module.id ?? a.chemin;
    const corps = boites.filter((b) => b.module === id && b.z < Z_CUISSON);
    if (!corps.length) continue;
    const x0 = Math.min(...corps.map((b) => b.x)), x1 = Math.max(...corps.map((b) => b.x + b.w));
    const y0 = Math.min(...corps.map((b) => b.y)), y1 = Math.max(...corps.map((b) => b.y + b.d));
    for (const b of boites) {
      if (!b.module || b.module === id || vus.has(b.module) || b.estMur || b.lampe || b.robinet || b.rot) continue;
      if (b.k === "comptoir" || b.k === "mur" || b.k === "fenetre" || b.k === "porte" || b.k === "dalle") continue;
      const m = typeDe.get(b.module);
      if (!m || NON_OBSTACLES_CUISSON.has(m.type)) continue;
      const ix = Math.min(x1, b.x + b.w) - Math.max(x0, b.x), iy = Math.min(y1, b.y + b.d) - Math.max(y0, b.y);
      if (ix <= 2 || iy <= 0.5) continue;
      if (b.z <= Z_CUISSON + 0.7 || b.z >= Z_CUISSON + HOTTE.min - 0.01) continue;
      vus.add(b.module);
      const hotte = (TYPES_HOTTE as readonly string[]).includes(m.type);
      const correction = hotte
        ? `retirer son « z » (bas automatique à ${Z_CUISSON + HOTTE.degagement} po, soit ${HOTTE.degagement} po au-dessus) ou régler « degagement » entre ${HOTTE.min} et ${HOTTE.max}`
        : m.type === "boite"
          ? `remplacer cette boîte par une vraie hotte (module hotteEncastree sous l'armoire, ou microHotte) : son bas se place seul à ${HOTTE.degagement} po au-dessus de la cuisson et l'armoire au-dessus se raccourcit`
          : `monter son bas à ${Z_CUISSON + HOTTE.degagement} po ou plus`;
      out.push({ niveau: "erreur", message: `« ${b.module} » est à ${frCuisson(b.z - Z_CUISSON)} po au-dessus de la cuisson « ${id} » (il faut ${HOTTE.min} po au moins, ${HOTTE.degagement} po d'usage). Correction : ${correction}.` });
    }
  }
  // armoire du haut au-dessus d'une hotte cheminée (la cheminée monte jusqu'au plafond)
  const cheminees = c.actifs.filter((a) => a.module.type === "hotteCheminee");
  for (const h of cheminees) {
    const hm = h.module as { mur?: string; de?: number; a?: number; id?: string };
    if (typeof hm.mur !== "string") continue;
    for (const u of c.actifs) {
      const um = u.module as { mur?: string; de?: number; a?: number; id?: string; type: string };
      if (um.type !== "armoireHaut" || um.mur !== hm.mur || typeof um.de !== "number" || typeof um.a !== "number") continue;
      if (Math.min(um.a, hm.a!) - Math.max(um.de, hm.de!) > 2) out.push({ niveau: "erreur", message: `« ${um.id ?? "armoire du haut"} » est au-dessus de la hotte cheminée « ${hm.id ?? "hotte"} » : une hotte cheminée monte jusqu'au plafond. Correction : retirer l'armoire au-dessus, ou prendre une hotte encastrée (hotteEncastree) sous l'armoire.` });
    }
  }
  return out;
}

const ELECTROS_COIN = new Set<string>(["cuisiniere", "plaqueEtFour", "laveVaisselle", "frigoEncastre", "refroidisseur", "tiroirElectro"]);

/** Coin du bas collé à un électro (sans remplissage) : avertissement. */
function problemesCoinElectro(c: ContexteRegles): Omit<Probleme, "regle">[] {
  let boites: Boite[];
  try { boites = construireBoites(c.scene, c.choix); } catch { return []; }
  const out: Omit<Probleme, "regle">[] = [];
  const murs = new Map(tousLesMurs(c.scene).map((m) => [m.id, m]));
  for (const b of boites) {
    const k = b.coin;
    if (!k || k.niveau !== "bas") continue;
    for (const a of c.actifs) {
      const m = a.module as { type: string; id?: string; mur?: string; de?: number; a?: number };
      if (!ELECTROS_COIN.has(m.type) || typeof m.mur !== "string" || typeof m.de !== "number" || typeof m.a !== "number") continue;
      if (m.mur !== k.mur && m.mur !== k.murCoin) continue;
      const mur = murs.get(m.mur);
      if (!mur) continue;
      const pres = Math.min(distanceAuCoin(mur, k.cadre, m.de), distanceAuCoin(mur, k.cadre, m.a));
      const bout = m.mur === k.mur ? k.LA : k.LB;
      if (Math.abs(pres - bout) < 1) out.push({ niveau: "avertissement", message: `Le coin « ${k.id} » touche « ${m.id ?? m.type} » : la porte du coin et la poignée de l'appareil se cognent. Correction : un remplissage de ${COIN.remplissage} po entre les deux (raccourcir le coin de ${COIN.remplissage} po, ou refaire coin.poser qui le pose).` });
    }
  }
  return out;
}
