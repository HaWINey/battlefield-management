/**
 * Lecture des NOMBRES et des MESURES dictés (français du Québec, tels que Whisper les écrit).
 * Module PUR : ni React, ni Prisma, ni réseau.
 *
 * Whisper rend tantôt des chiffres (« 42 pouces et 3/8 », « 1 220 mm »), tantôt des lettres
 * (« quarante-deux pouces et trois huitièmes »), souvent sans accents ni traits d'union. Tout passe
 * d'abord par `jetons()` (minuscules, accents retirés, ponctuation nettoyée), puis par les lecteurs.
 */

/** Minuscules, accents retirés, traits d'union et ponctuation remplacés par des espaces (« / », « , » et « . » des nombres gardés). */
export function normaliser(texte: string): string {
  return texte
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/(\d)\s*(?:''|")/g, "$1 po ")
    .replace(/(\d)\s*'/g, "$1 pi ")
    .replace(/(\d)[,.](\d)/g, "$1#$2") // virgule ou point décimal : protégé
    .replace(/(\d)\s*\/\s*(\d)/g, "$1/$2")
    .replace(/[-–—_]/g, " ")
    .replace(/[^a-z0-9#/' ]+/g, " ")
    .replace(/'/g, " ")
    .replace(/#/g, ".")
    .replace(/\s+/g, " ")
    .trim();
}

export function jetons(texte: string): string[] {
  const t = normaliser(texte);
  return t ? t.split(" ") : [];
}

const UNITES_MOTS: Record<string, number> = {
  zero: 0, un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9,
  dix: 10, onze: 11, douze: 12, treize: 13, quatorze: 14, quinze: 15, seize: 16,
  vingt: 20, vingts: 20, trente: 30, quarante: 40, cinquante: 50, soixante: 60,
  septante: 70, huitante: 80, octante: 80, nonante: 90,
};

/** Dénominateurs dictés : « demi », « tiers », « quart », « huitième », « seizième », « trente-deuxième ». */
const DENOMINATEURS: Record<string, number> = {
  demi: 2, demie: 2, demis: 2, demies: 2,
  tiers: 3, quart: 4, quarts: 4,
  cinquieme: 5, cinquiemes: 5, sixieme: 6, sixiemes: 6,
  huitieme: 8, huitiemes: 8, seizieme: 16, seiziemes: 16,
  dixieme: 10, dixiemes: 10,
};

export const estMotNombre = (j: string): boolean => j in UNITES_MOTS || j === "cent" || j === "cents" || j === "mille" || j === "mil";
const estChiffres = (j: string) => /^\d+$/.test(j);
const estDecimal = (j: string) => /^\d+\.\d+$/.test(j);
const estFraction = (j: string) => /^\d+\/\d+$/.test(j);

/**
 * Entier dicté à partir de `i` (lettres, chiffres, « 1 220 » en groupes de trois) jusqu'à 9999.
 * Renvoie null si aucun nombre ne commence à `i`.
 */
export function lireEntier(t: string[], i: number): { valeur: number; fin: number } | null {
  // Chiffres : « 1220 », « 1 220 » (espace des milliers), « 42 ».
  if (estChiffres(t[i] ?? "")) {
    let s = t[i];
    let j = i + 1;
    if (s.length <= 1 && /^\d{3}$/.test(t[j] ?? "") && Number(s) > 0) { s += t[j]; j += 1; }
    const v = Number(s);
    return Number.isFinite(v) && v <= 9999 ? { valeur: v, fin: j } : null;
  }
  let total = 0;
  let courant = 0;
  let j = i;
  let vu = false;
  let precedent = "";
  while (j < t.length) {
    const m = t[j];
    if (m === "et" && vu && (t[j + 1] === "un" || t[j + 1] === "une" || t[j + 1] === "onze") && courant % 10 === 0 && courant >= 20) { j += 1; continue; }
    if (m in UNITES_MOTS) {
      const v = UNITES_MOTS[m];
      if ((m === "vingt" || m === "vingts") && precedent === "quatre") courant = courant - 4 + 80;
      else {
        // Deux unités qui se suivent sans être un composé (« huit deux ») : on s'arrête, c'est un 2e nombre.
        if (vu && v < 10 && courant % 10 !== 0) break;
        if (vu && v >= 10 && v < 20 && courant % 100 !== 0 && !(courant % 100 === 60 || courant % 100 === 80)) break;
        if (vu && v >= 20 && courant % 100 !== 0) break;
        courant += v;
      }
      vu = true;
      precedent = m;
      j += 1;
      continue;
    }
    if (m === "cent" || m === "cents") {
      if (vu && courant >= 100) break;
      courant = (courant || 1) * 100;
      vu = true;
      precedent = m;
      j += 1;
      continue;
    }
    if (m === "mille" || m === "mil") {
      if (total > 0) break;
      total += (courant || 1) * 1000;
      courant = 0;
      vu = true;
      precedent = m;
      j += 1;
      continue;
    }
    break;
  }
  if (!vu) return null;
  const valeur = total + courant;
  return valeur <= 9999 ? { valeur, fin: j } : null;
}

/** Fraction seule : « 3/8 », « trois huitièmes », « un quart », « demi », « trois quarts », « 3 seizièmes », « trente-deuxièmes ». */
export function lireFraction(t: string[], i: number): { valeur: number; fin: number } | null {
  const j0 = t[i] ?? "";
  if (estFraction(j0)) {
    const [a, b] = j0.split("/").map(Number);
    return b > 0 && a < b * 4 ? { valeur: a / b, fin: i + 1 } : null;
  }
  if (j0 === "demi" || j0 === "demie") return { valeur: 0.5, fin: i + 1 };
  if (j0 === "quart") return { valeur: 0.25, fin: i + 1 };
  const n = lireEntier(t, i);
  if (!n) return null;
  let k = n.fin;
  if (t[k] === "sur") { // « trois sur huit »
    const d = lireEntier(t, k + 1);
    return d && d.valeur > 0 && n.valeur < d.valeur ? { valeur: n.valeur / d.valeur, fin: d.fin } : null;
  }
  // « trente-deuxièmes » : « trente deuxiemes ».
  if (t[k] === "trente" && /^deuxiemes?$/.test(t[k + 1] ?? "")) return n.valeur < 32 ? { valeur: n.valeur / 32, fin: k + 2 } : null;
  const den = DENOMINATEURS[t[k] ?? ""];
  if (!den) return null;
  k += 1;
  return n.valeur < den ? { valeur: n.valeur / den, fin: k } : null;
}

/**
 * Quantité : entier, décimal (« 1,5 », « un virgule cinq »), entier + fraction (« 42 et 3/8 »,
 * « quarante-deux et trois huitièmes », « 8 et demi ») ou fraction seule.
 */
export function lireQuantite(t: string[], i: number): { valeur: number; fin: number } | null {
  if (estDecimal(t[i] ?? "")) return { valeur: Number(t[i]), fin: i + 1 };
  const f0 = lireFraction(t, i);
  const e = lireEntier(t, i);
  if (!e) return f0;
  if (f0 && f0.fin > e.fin) return f0; // « trois huitièmes » : la fraction est plus longue que l'entier
  let { valeur, fin } = e;
  if (t[fin] === "virgule" || t[fin] === "point") {
    const d = t[fin + 1] ?? "";
    if (estChiffres(d)) return { valeur: Number(`${valeur}.${d}`), fin: fin + 2 };
    const dl = lireEntier(t, fin + 1);
    if (dl) return { valeur: Number(`${valeur}.${dl.valeur}`), fin: dl.fin };
    return { valeur, fin };
  }
  const apresEt = t[fin] === "et" ? fin + 1 : fin;
  const fr = lireFraction(t, apresEt);
  if (fr && fr.valeur < 1) { valeur += fr.valeur; fin = fr.fin; }
  return { valeur, fin };
}

export type UniteDictee = "po" | "pi" | "mm" | "cm" | "m";
const UNITES: Record<string, UniteDictee> = {
  po: "po", pouce: "po", pouces: "po", pousse: "po", pousses: "po", inch: "po", inches: "po", pc: "po",
  pi: "pi", pied: "pi", pieds: "pi", pie: "pi", pies: "pi", feet: "pi", foot: "pi",
  mm: "mm", millimetre: "mm", millimetres: "mm", milimetre: "mm", milimetres: "mm", millimeter: "mm", millimeters: "mm",
  cm: "cm", centimetre: "cm", centimetres: "cm", centimeter: "cm", centimeters: "cm",
  m: "m", metre: "m", metres: "m", meter: "m", meters: "m", maitre: "m", maitres: "m",
};
const MM: Record<UniteDictee, number> = { po: 25.4, pi: 304.8, mm: 1, cm: 10, m: 1000 };

export interface MesureDictee {
  mm: number;
  /** Unité dite (la première) ; null = nombre nu, lu dans l'unité par défaut. */
  unite: UniteDictee | null;
  /** Nombre de jetons lus. */
  fin: number;
}

/**
 * Mesure dictée à partir de `i` : « quarante-deux pouces et trois huitièmes », « huit pieds deux »,
 * « 8 pieds 2 pouces et demi », « mille deux cent vingt millimètres », « deux mètres cinquante »,
 * « 1,5 mètre », « 42 3/8 », ou un nombre nu (lu dans `uniteNue`). Millimètres ENTIERS, arrondis.
 */
export function lireMesure(t: string[], i = 0, uniteNue: UniteDictee = "po"): MesureDictee | null {
  const q1 = lireQuantite(t, i);
  if (!q1) return null;
  let k = q1.fin;
  // « 42 3/8 » : fraction collée à l'entier, sans « et ».
  if (Number.isInteger(q1.valeur) && estFraction(t[k] ?? "")) {
    const fr = lireFraction(t, k);
    if (fr && fr.valeur < 1) { q1.valeur += fr.valeur; k = fr.fin; }
  }
  const u1 = UNITES[t[k] ?? ""];
  if (!u1) {
    const mm = Math.round(q1.valeur * MM[uniteNue]);
    return mm > 0 && mm <= 100_000 ? { mm, unite: null, fin: k } : null;
  }
  k += 1;
  let mm = q1.valeur * MM[u1];
  // Reste après l'unité : pouces après des pieds, centimètres après des mètres, fraction après des pouces.
  const apresEt = t[k] === "et" ? k + 1 : k;
  if (u1 === "po") {
    const fr = lireFraction(t, apresEt);
    if (fr && fr.valeur < 1) { mm += fr.valeur * MM.po; k = fr.fin; }
  } else if (u1 === "pi" || u1 === "m") {
    const q2 = lireQuantite(t, apresEt);
    if (q2) {
      const u2 = UNITES[t[q2.fin] ?? ""];
      if (u1 === "pi" && !u2 && q2.valeur < 1) {
        // « huit pieds et demi » : fraction de PIED.
        mm += q2.valeur * MM.pi;
        k = q2.fin;
      } else if (u1 === "pi" && (!u2 || u2 === "po") && q2.valeur < 12) {
        mm += q2.valeur * MM.po;
        k = q2.fin + (u2 ? 1 : 0);
        if (u2) { // « 8 pieds 2 pouces et 3/8 »
          const a = t[k] === "et" ? k + 1 : k;
          const fr = lireFraction(t, a);
          if (fr && fr.valeur < 1 && Number.isInteger(q2.valeur)) { mm += fr.valeur * MM.po; k = fr.fin; }
        }
      } else if (u1 === "m" && (!u2 || u2 === "cm") && q2.valeur < 100) {
        mm += q2.valeur * MM.cm;
        k = q2.fin + (u2 ? 1 : 0);
      } else if (u1 === "m" && u2 === "mm" && q2.valeur < 1000) {
        mm += q2.valeur;
        k = q2.fin + 1;
      }
    }
  }
  const r = Math.round(mm);
  return r > 0 && r <= 100_000 ? { mm: r, unite: u1, fin: k } : null;
}
