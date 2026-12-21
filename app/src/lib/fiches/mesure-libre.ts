/**
 * Mesure tapée librement sur le pavé numérique du croquis — module PUR (client et serveur).
 *
 * Accepte :
 *   pieds et pouces  « 12' 7 1/2" », « 12'7 », « 12 pi 7 1/2 po », « 12' »
 *   pouces seuls     « 151 1/2 », « 151 1/2" », « 151,5 po », « 3/4 »
 *   métrique         « 383 cm », « 3,83 m », « 3830 mm »
 * Un nombre sans unité = des POUCES (habitude du chantier).
 *
 * La base ne garde que des millimètres entiers ; l'unité tapée sert seulement à réafficher.
 */

export type UniteSaisie = "pi-po" | "po" | "cm" | "m";

export interface MesureLue {
  mm: number;
  unite: UniteSaisie;
}

const MM_PAR_PO = 25.4;
/** 100 m : au-delà, c'est une faute de frappe (même borne que la fiche). */
export const MM_MAX_SAISIE = 100_000;

/** « 7 », « 7.5 », « 7 1/2 », « 1/2 » → pouces ; null si illisible. */
function lirePouces(t: string): number | null {
  const s = t.trim();
  if (!s) return 0;
  const m = /^(?:(\d+(?:\.\d+)?)(?:\s+|-)?(?:(\d+)\/(\d+))?|(\d+)\/(\d+))$/.exec(s);
  if (!m) return null;
  if (m[4]) return Number(m[5]) === 0 ? null : Number(m[4]) / Number(m[5]);
  if (m[2] && Number(m[3]) === 0) return null;
  return Number(m[1]) + (m[2] ? Number(m[2]) / Number(m[3]) : 0);
}

/** Texte → mesure (mm entiers + unité), ou null si vide, illisible, nulle ou hors bornes. */
export function lireMesure(brute: string): MesureLue | null {
  let t = brute
    .toLowerCase()
    .replace(/[’′‘`]/g, "'")
    .replace(/[″“”]|''/g, '"')
    .replace(/,/g, ".")
    .replace(/\s+/g, " ")
    .trim();
  if (!t) return null;
  t = t.replace(/\s*(pieds?|pi)\b\.?/g, "'").replace(/\s*(pouces?|po)\b\.?/g, '"').trim();

  let mm: number | null = null;
  let unite: UniteSaisie;
  const metrique = /^(\d+(?:\.\d+)?)\s*(mm|cm|m)$/.exec(t);
  if (metrique) {
    const v = Number(metrique[1]);
    unite = metrique[2] === "m" ? "m" : "cm";
    mm = metrique[2] === "mm" ? v : metrique[2] === "cm" ? v * 10 : v * 1000;
  } else if (t.includes("'")) {
    const m = /^(\d+(?:\.\d+)?)\s*'\s*(.*?)\s*"?$/.exec(t);
    if (!m) return null;
    const po = lirePouces(m[2]);
    if (po === null) return null;
    unite = "pi-po";
    mm = (Number(m[1]) * 12 + po) * MM_PAR_PO;
  } else {
    const po = lirePouces(t.replace(/"$/, ""));
    if (po === null) return null;
    unite = "po";
    mm = po * MM_PAR_PO;
  }
  if (mm === null || !isFinite(mm)) return null;
  const arrondi = Math.round(mm);
  if (arrondi <= 0 || arrondi > MM_MAX_SAISIE) return null;
  return { mm: arrondi, unite };
}

/** Pouces → « 7 1/2 » au 1/8 près (sans le symbole). */
function textePouces(po: number): string {
  const huitiemes = Math.round(po * 8);
  const entier = Math.floor(huitiemes / 8);
  let reste = huitiemes % 8;
  if (reste === 0) return `${entier}`;
  let den = 8;
  while (reste % 2 === 0) { reste /= 2; den /= 2; }
  return entier > 0 ? `${entier} ${reste}/${den}` : `${reste}/${den}`;
}

const nombreFr = (v: number, decimales: number) => new Intl.NumberFormat("fr-CA", { maximumFractionDigits: decimales }).format(v);

/** mm → texte dans l'unité donnée : « 12' 7 1/2" », « 151 1/2" », « 384,8 cm », « 3,848 m ». */
export function afficherMesure(mm: number, unite: UniteSaisie): string {
  if (unite === "cm") return `${nombreFr(mm / 10, 1)} cm`;
  if (unite === "m") return `${nombreFr(mm / 1000, 3)} m`;
  const huitiemes = Math.round((mm / MM_PAR_PO) * 8);
  if (unite === "po") return `${textePouces(huitiemes / 8)}"`;
  const pieds = Math.floor(huitiemes / (12 * 8));
  const resteHuitiemes = huitiemes - pieds * 12 * 8;
  if (pieds === 0) return `${textePouces(resteHuitiemes / 8)}"`;
  return resteHuitiemes === 0 ? `${pieds}'` : `${pieds}' ${textePouces(resteHuitiemes / 8)}"`;
}

/** Écart de fermeture affiché en clair dans l'unité donnée (« 4 cm », « 1 1/2" »). */
export function afficherEcart(mm: number, unite: UniteSaisie): string {
  if (unite === "pi-po" || unite === "po") return afficherMesure(mm, mm >= 12 * MM_PAR_PO ? "pi-po" : "po");
  return mm >= 1000 && unite === "m" ? afficherMesure(mm, "m") : afficherMesure(mm, "cm");
}
