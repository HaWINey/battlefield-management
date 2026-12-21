/**
 * « Signaler un problème » depuis la page de suivi (J2 du plan « la suite ») — code PUR, partagé par la page (aperçu
 * de l'endroit touché) et la route publique (vérification). Le client touche l'endroit dans SA 3D (module, zone, rôle,
 * porte ou tiroir), décrit, joint une photo ; une demande de service se crée (module /service). Le libellé est
 * RECALCULÉ sur le serveur à partir de la scène signée : rien de ce que la page envoie n'est cru tel quel.
 */

import { LIBELLES_ROLES, ROLES_FINIS, type ConfigScene, type Module, type RoleFini } from "./scene/schema";

export const MAX_TEXTE_SIGNALEMENT = 1000;
export const MAX_PHOTOS_SIGNALEMENT = 3;
/** JPEG réduit sur l'appareil (1600 px). */
export const MAX_PHOTO_SIGNALEMENT = 1_500_000;
/** Limites anti-abus : par adresse IP et par heure, par projet et par jour. */
export const LIMITE_IP_HEURE = 6;
export const LIMITE_PROJET_JOUR = 5;

/** Endroit touché dans la 3D, tel que gardé sur la demande (DemandeService.element). */
export interface ElementTouche {
  module: string | null;
  zone: string | null;
  role: RoleFini | null;
  /** Porte, tiroir ou électro touché (« b3:t0 »). */
  ouvrant: string | null;
  /** Point touché (po), pour retrouver l'endroit dans la 3D. */
  point: [number, number, number] | null;
  /** « Tiroir — Armoire du bas, Îlot » (recalculé sur le serveur). */
  libelle: string;
  /** Poste de la fiche « installé » (s'il y en a un) et sa garantie, ajoutés sur le serveur. */
  poste?: string | null;
}

/** Erreur lisible par le client. */
export class SignalementInvalide extends Error {}

const ID = /^[A-Za-z0-9_:.-]{1,80}$/;
const id = (v: unknown) => (typeof v === "string" && ID.test(v) ? v : null);

/** Vérifie le texte (non vide, borné) ; lève SignalementInvalide. */
export function verifierTexte(brut: unknown): string {
  const t = typeof brut === "string" ? brut.trim() : "";
  if (t.length < 3) throw new SignalementInvalide("Décrivez le problème en quelques mots.");
  if (t.length > MAX_TEXTE_SIGNALEMENT) throw new SignalementInvalide(`Description trop longue (${MAX_TEXTE_SIGNALEMENT} caractères au plus).`);
  return t;
}

/** Endroit reçu de la page : identifiants simples, point fini et raisonnable ; le reste est ignoré. null = rien touché. */
export function verifierElement(brut: unknown): Omit<ElementTouche, "libelle"> | null {
  if (!brut || typeof brut !== "object") return null;
  const o = brut as Record<string, unknown>;
  const role = typeof o.role === "string" && (ROLES_FINIS as readonly string[]).includes(o.role) ? (o.role as RoleFini) : null;
  const p = Array.isArray(o.point) && o.point.length === 3 && o.point.every((v) => typeof v === "number" && Number.isFinite(v) && Math.abs(v) < 100_000)
    ? (o.point.map((v) => Math.round((v as number) * 10) / 10) as [number, number, number]) : null;
  const e = { module: id(o.module), zone: id(o.zone), role, ouvrant: id(o.ouvrant), point: p };
  return e.module || e.zone || e.role || e.ouvrant || e.point ? e : null;
}

const TYPES: Partial<Record<Module["type"], string>> = {
  armoireBas: "Armoire du bas", armoireHaut: "Armoire du haut", armoireJusquauComptoir: "Armoire du haut", colonne: "Colonne", garageElectros: "Garage à électros",
  cellier: "Cellier", tablettes: "Tablettes", frigoEncastre: "Réfrigérateur", plaqueEtFour: "Four encastré", cuisiniere: "Cuisinière", hotteCheminee: "Hotte", hotteEncastree: "Hotte encastrée", microHotte: "Micro-ondes à hotte",
  evier: "Évier", laveVaisselle: "Lave-vaisselle", dosseret: "Dosseret", buffet: "Buffet", portesCoulissantes: "Garde-manger", toilette: "Toilette", vanite: "Vanité",
  ilot: "Îlot", peninsule: "Péninsule", table: "Table", tabourets: "Tabourets", luminaires: "Luminaires", escalier: "Escalier", armoireCoin: "Armoire de coin", boite: "Meuble",
};

/** Tous les modules de la scène (éléments fixes, bases et variantes des zones). */
function modules(scene: ConfigScene): Module[] {
  return [...scene.elementsFixes, ...scene.zones.flatMap((z) => [...(z.base ?? []), ...(z.variantes ?? []).flatMap((v) => v.modules)])];
}

/** Façade touchée : « Tiroir », « Porte », « Porte du lave-vaisselle »… (null = pas une façade). */
export function libelleOuvrant(ouvrant: string | null | undefined): string | null {
  if (!ouvrant) return null;
  const s = ouvrant.slice(ouvrant.lastIndexOf(":") + 1);
  if (/^t\d+$/.test(s) || s === "ec") return "Tiroir";
  if (/^p\d+$/.test(s) || s === "eg" || s === "ed") return "Porte";
  if (s === "lv") return "Porte du lave-vaisselle";
  if (s === "four") return "Porte du four";
  return "Porte ou tiroir";
}

/** Libellé lisible de l'endroit touché : « Tiroir — Armoire du bas, Îlot (Armoires du bas) ». */
export function libelleElement(scene: ConfigScene | null, e: Omit<ElementTouche, "libelle">): string {
  const parts: string[] = [];
  const facade = libelleOuvrant(e.ouvrant);
  if (e.module?.startsWith("mur:")) {
    const mid = e.module.slice(4);
    const m = scene ? [...scene.murs, ...scene.zones.flatMap((z) => (z.variantes ?? []).flatMap((v) => v.murs ?? []))].find((x) => x.id === mid) : undefined;
    parts.push(m?.nom ? `Mur « ${m.nom} »` : "Mur");
  } else {
    const mod = scene && e.module ? modules(scene).find((m) => m.id === e.module) : undefined;
    const type = mod ? TYPES[mod.type] ?? null : null;
    if (type) parts.push(type);
  }
  const zone = scene && e.zone ? scene.zones.find((z) => z.id === e.zone)?.titre : undefined;
  if (zone && !parts.includes(zone)) parts.push(zone);
  const role = e.role ? scene?.finis[e.role]?.titre ?? LIBELLES_ROLES[e.role] : null;
  const base = parts.join(", ");
  const texte = [facade, base].filter(Boolean).join(" — ") || role || "Endroit touché dans la 3D";
  return role && texte !== role ? `${texte} (${role.toLowerCase()})` : texte;
}

/** Titre de la demande : « Tiroir — Armoire du bas : ce tiroir frotte… » (200 caractères au plus). */
export function titreSignalement(texte: string, libelle: string | null): string {
  const court = texte.replace(/\s+/g, " ").slice(0, 120);
  return (libelle ? `${libelle} : ${court}` : court).slice(0, 200);
}
