/**
 * Relevé guidé (lot D) — petites MARQUES rangées dans la note d'un élément de la fiche. Module PUR.
 *
 * Les colonnes d'ElementPiece ne disent ni le sens d'ouverture d'une porte, ni sa sorte exacte (porte-patio,
 * arche, passe-plat), ni la largeur du cadrage, ni « à démolir » : plutôt que d'ajouter des colonnes, ces
 * renseignements vont dans la note, dans une marque lisible et stable :
 *
 *     « Cadre abîmé en bas. [guide sorte=PORTE_PATIO; sens=COULISSANT_DROITE; cadrage=89; demolir=1] »
 *
 * Le texte libre de l'équipe est toujours gardé tel quel ; seule la marque est réécrite.
 */

/** Une seule marque par note, à la fin. */
const MARQUE = /\s*\[guide(?:\s+([^\]]*))?\]\s*/;
const CLE = /^[a-z]{1,20}$/;
const VALEUR = /^[A-Za-z0-9_.-]{1,40}$/;

export type Marques = Record<string, string>;

/** Les marques d'une note (vide si aucune). Une paire mal formée est ignorée, jamais une erreur. */
export function lireMarques(note: string | null | undefined): Marques {
  const m = note ? MARQUE.exec(note) : null;
  if (!m || !m[1]) return {};
  const out: Marques = {};
  for (const paire of m[1].split(";")) {
    const [k, v] = paire.split("=").map((x) => x?.trim() ?? "");
    if (k && v && CLE.test(k) && VALEUR.test(v)) out[k] = v;
  }
  return out;
}

/** Le texte libre de la note, sans la marque. */
export function texteLibre(note: string | null | undefined): string {
  return (note ?? "").replace(MARQUE, " ").replace(/\s+/g, " ").trim();
}

/**
 * Réécrit la note avec ces marques (fusionnées avec celles déjà présentes ; une valeur `null` retire la clé).
 * Clés triées : la même saisie donne toujours la même note. Rien à marquer et pas de texte → null.
 */
export function ecrireMarques(note: string | null | undefined, changements: Record<string, string | number | null | undefined>): string | null {
  const m: Marques = { ...lireMarques(note) };
  for (const [k, v] of Object.entries(changements)) {
    if (!CLE.test(k)) continue;
    if (v === null || v === undefined || v === "") delete m[k];
    else {
      const s = String(v);
      if (VALEUR.test(s)) m[k] = s;
    }
  }
  const libre = texteLibre(note);
  const cles = Object.keys(m).sort();
  const marque = cles.length ? `[guide ${cles.map((k) => `${k}=${m[k]}`).join("; ")}]` : "";
  const tout = [libre, marque].filter(Boolean).join(" ");
  return tout || null;
}

/** « À démolir » écrit par l'équipe (nom ou note) ou marqué par le relevé guidé. */
const MOT_DEMOLIR = /(?:^|[^a-zà-ÿ])(?:à|a)\s+d[ée]molir(?![a-z])|(?:^|[^a-zà-ÿ])d[ée]molition(?![a-z])/i;
const MOT_GARDER = /ne\s+pas\s+(?:le\s+|la\s+|les\s+)?d[ée]molir|(?:à|a)\s+garder|on\s+garde/i;
export function marqueADemolir(e: { nom?: string | null; note?: string | null }): boolean {
  const m = lireMarques(e.note).demolir;
  if (m === "1") return true;
  if (m === "0") return false;
  const texte = `${e.nom ?? ""} ${texteLibre(e.note)}`;
  return !MOT_GARDER.test(texte) && MOT_DEMOLIR.test(texte);
}
