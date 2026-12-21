/**
 * Plan 18 (porte-à-porte), chantier A, T1.4 : lecture du rôle d'évaluation foncière (MAMH, XML « RL », données
 * ouvertes) — fonctions pures, testées dans role.test.ts.
 *
 * Codes vérifiés le 2026-11-21 dans RL23072_2026.xml (Saint-Augustin-de-Desmaures) et dans le « Répertoire des
 * renseignements prescrits du rôle d'évaluation foncière » v2.5 (MAMH) :
 *   RL0104A..F  matricule : division(4) section(2) emplacement(4) chiffre autovérificateur(1) bâtiment(3) local(4)
 *   RL0105A     code d'utilisation prédominante (CUBF)
 *   RL0201Gx    date initiale d'inscription au rôle de CHAQUE propriétaire (on garde la plus récente ≈ date d'achat)
 *   RL0302A     superficie du terrain (m²)
 *   RL0306A     nombre maximal d'étages
 *   RL0307A     année de construction originelle (RL0307B : R réelle / E estimée)
 *   RL0308A     aire d'étages du bâtiment principal (m²)
 *   RL0311A     nombre de logements
 *   RL0404A     valeur de l'immeuble au rôle EN VIGUEUR (RL0405A = valeur au rôle ANTÉRIEUR : non retenue)
 *
 * AUCUN nom : le fichier ouvert n'en contient pas, et seule cette liste blanche de balises est lue. Toute autre balise
 * (dont d'éventuels noms de propriétaires) est ignorée.
 */

export const URL_INDEX_ROLE_ANNUEL = "https://donneesouvertes.affmunqc.net/role/indexRole2026.csv";
export const URL_INDEX_ROLE_TRIMESTRIEL = "https://www.mamh.gouv.qc.ca/role/indexRole.csv";
export const ATTRIBUTION_ROLE = "Rôle d'évaluation foncière, ministère des Affaires municipales et de l'Habitation, CC-BY 4.0";

export interface UniteRole {
  matricule: string;
  utilisation: string | null;
  anneeConstruction: number | null;
  nbLogements: number | null;
  etages: number | null;
  aireEtagesM2: number | null;
  aireTerrainM2: number | null;
  valeur: number | null;
  /** RL0402A (terrain) et RL0403A (bâtiment), rôle en vigueur. */
  valeurTerrain: number | null;
  valeurBatiment: number | null;
  /** AAAA-MM-JJ */
  dateInscription: string | null;
  /** Adresses de l'unité (RL0101x : numéro inférieur Ax, supérieur Cx, nom de voie Gx) — pour les logements sans matricule. */
  adresses: { de: number; a: number; suffixe: string | null; voie: string }[];
}

/** Contenu texte de la première balise <nom>…</nom> d'un bloc (pas d'attributs dans ce format). */
function balise(bloc: string, nom: string): string | null {
  const debut = bloc.indexOf(`<${nom}>`);
  if (debut < 0) return null;
  const d = debut + nom.length + 2;
  const fin = bloc.indexOf(`</${nom}>`, d);
  if (fin < 0) return null;
  const v = bloc.slice(d, fin).trim();
  return v ? decoderEntites(v) : null;
}

function toutes(bloc: string, nom: string): string[] {
  const res: string[] = [];
  const ouvre = `<${nom}>`;
  const ferme = `</${nom}>`;
  let i = bloc.indexOf(ouvre);
  while (i >= 0) {
    const d = i + ouvre.length;
    const f = bloc.indexOf(ferme, d);
    if (f < 0) break;
    res.push(bloc.slice(d, f).trim());
    i = bloc.indexOf(ouvre, f);
  }
  return res;
}

function decoderEntites(s: string): string {
  return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
}

const entier = (v: string | null, min: number, max: number): number | null => {
  if (v === null) return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n) : null;
};
const reel = (v: string | null): number | null => {
  if (v === null) return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * Matricule sur 18 chiffres, comme dans le RQA : bâtiment et local absents = zéros ; chiffre autovérificateur absent
 * (Lévis, MRC de La Jacques-Cartier et de La Côte-de-Beaupré n'ont pas RL0104D) = « 0 », comme le RQA de ces villes.
 */
export function matriculeRole(bloc: string): string | null {
  const p = (nom: string, long: number, requis: boolean) => {
    const v = balise(bloc, nom);
    if (v === null) return requis ? null : "0".repeat(long);
    return /^\d+$/.test(v) && v.length <= long ? v.padStart(long, "0") : null;
  };
  const parts = [p("RL0104A", 4, true), p("RL0104B", 2, true), p("RL0104C", 4, true), p("RL0104D", 1, false), p("RL0104E", 3, false), p("RL0104F", 4, false)];
  return parts.every((x) => x !== null) ? parts.join("") : null;
}

/** Un bloc <RLUEx>…</RLUEx> → unité d'évaluation (null si pas de matricule lisible). */
export function lireUniteRole(bloc: string): UniteRole | null {
  const matricule = matriculeRole(bloc);
  if (!matricule) return null;
  const dates = toutes(bloc, "RL0201Gx").filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  return {
    matricule,
    utilisation: balise(bloc, "RL0105A"),
    anneeConstruction: entier(balise(bloc, "RL0307A"), 1600, 2100),
    nbLogements: entier(balise(bloc, "RL0311A"), 0, 99999),
    etages: entier(balise(bloc, "RL0306A"), 0, 999),
    aireEtagesM2: reel(balise(bloc, "RL0308A")),
    aireTerrainM2: reel(balise(bloc, "RL0302A")),
    valeur: entier(balise(bloc, "RL0404A"), 0, 2_000_000_000),
    valeurTerrain: entier(balise(bloc, "RL0402A"), 0, 2_000_000_000),
    valeurBatiment: entier(balise(bloc, "RL0403A"), 0, 2_000_000_000),
    dateInscription: dates.length ? dates[dates.length - 1] : null,
    adresses: toutes(bloc, "RL0101x").flatMap((x) => {
      const de = Number(balise(x, "RL0101Ax"));
      const a = Number(balise(x, "RL0101Cx") ?? de);
      const voie = balise(x, "RL0101Gx");
      const suffixe = balise(x, "RL0101Bx");
      return Number.isFinite(de) && de > 0 && voie ? [{ de, a: Number.isFinite(a) && a >= de ? a : de, suffixe: suffixe ? suffixe.toUpperCase() : null, voie }] : [];
    }),
  };
}

const normVoie = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim();

/**
 * La rue du RQA (« Rue Lionel-Groulx », « Chemin du Haut-Fossambault ») correspond-elle au nom de voie du rôle
 * (RL0101Gx : « Lionel-Groulx », « Haut-Fossambault », « Route 138 ») ? Égalité ou fin de nom, sans accents ni casse.
 */
export function voieCorrespond(rueRqa: string, voieRole: string): boolean {
  const r = normVoie(rueRqa);
  const v = normVoie(voieRole);
  return !!v && (r === v || r.endsWith(` ${v}`));
}

/** Numéro civique d'une adresse du RQA : « 4922D » → { n: 4922, suffixe: "D" }, « 688 1/2 » → { n: 688, suffixe: "1/2" }. */
export function numeroCivique(numero: string): { n: number; suffixe: string | null } | null {
  const m = numero.match(/^(\d+)\s*(.*)$/);
  return m ? { n: Number(m[1]), suffixe: m[2].trim().toUpperCase() || null } : null;
}

/** Une adresse du rôle couvre-t-elle ce numéro civique (plage Ax–Cx, même suffixe) ? */
export function numeroCouvert(civ: { n: number; suffixe: string | null }, adr: { de: number; a: number; suffixe: string | null }): boolean {
  if (civ.suffixe !== adr.suffixe) return false;
  return civ.suffixe ? civ.n === adr.de : civ.n >= adr.de && civ.n <= adr.a;
}

/**
 * Découpe un flux XML en blocs <RLUEx>…</RLUEx> sans tout garder en mémoire : `pousser(morceau)` renvoie les blocs
 * complets, le reste attend le morceau suivant (mémoire = un bloc + un morceau).
 */
export class DecoupeurUnites {
  private tampon = "";
  pousser(morceau: string): string[] {
    this.tampon += morceau;
    const blocs: string[] = [];
    for (;;) {
      const d = this.tampon.indexOf("<RLUEx>");
      if (d < 0) {
        // Garder seulement la fin (une balise peut être coupée entre deux morceaux).
        if (this.tampon.length > 16) this.tampon = this.tampon.slice(-16);
        break;
      }
      const f = this.tampon.indexOf("</RLUEx>", d);
      if (f < 0) {
        if (d > 0) this.tampon = this.tampon.slice(d);
        break;
      }
      blocs.push(this.tampon.slice(d, f + 8));
      this.tampon = this.tampon.slice(f + 8);
    }
    return blocs;
  }
}

/** Code de municipalité de l'en-tête du fichier (<RLM01A>23072</RLM01A>). */
export function codeMunicipaliteEntete(debutFichier: string): string | null {
  const m = debutFichier.match(/<RLM01A>\s*(\d{1,5})\s*<\/RLM01A>/);
  return m ? m[1].padStart(5, "0") : null;
}

/** Une ligne de l'index du MAMH (« code géographique,nom du territoire,lien[,date de modification] »). */
export function lireLigneIndex(ligne: string): { code: string; nom: string; lien: string } | null {
  const l = ligne.replace(/^﻿/, "").trim();
  if (!l) return null;
  const m = l.match(/^(\d{1,5}),(.*),(https?:\/\/[^,\s]+)(?:,.*)?$/);
  if (!m) return null;
  return { code: m[1].padStart(5, "0"), nom: m[2].replace(/^"|"$/g, ""), lien: m[3] };
}

/**
 * Deux unités du rôle possibles pour une même adresse sans matricule (condos d'un même immeuble) : on garde seulement
 * les valeurs COMMUNES (souvent l'année et les étages du bâtiment) ; les autres (valeur, date d'inscription) → null.
 */
export function valeursCommunes(a: UniteRole, b: UniteRole): UniteRole {
  const c = <K extends keyof UniteRole>(k: K) => (a[k] === b[k] ? a[k] : null);
  return {
    matricule: a.matricule === b.matricule ? a.matricule : "AMBIGU",
    utilisation: c("utilisation"), anneeConstruction: c("anneeConstruction"), nbLogements: c("nbLogements"), etages: c("etages"),
    aireEtagesM2: c("aireEtagesM2"), aireTerrainM2: c("aireTerrainM2"), valeur: c("valeur"), valeurTerrain: c("valeurTerrain"), valeurBatiment: c("valeurBatiment"), dateInscription: c("dateInscription"),
    adresses: [],
  } as UniteRole;
}
