/**
 * Polices permises (module 13 R22) : liste fermée de Google Fonts (aucun nom libre n'atteint le CSS ni une URL) ou
 * fichier .woff2 téléversé (« fichier:<Document.id> », compté dans le stockage). Repli : police système.
 */
export const GOOGLE_FONTS_PERMISES = [
  "Inter", "Roboto", "Open Sans", "Lato", "Montserrat", "Poppins", "Outfit", "Nunito", "Nunito Sans", "Raleway",
  "Source Sans 3", "Work Sans", "DM Sans", "Manrope", "Rubik", "Mulish", "Barlow", "Barlow Condensed", "Oswald",
  "Archivo", "Figtree", "Plus Jakarta Sans", "IBM Plex Sans", "PT Sans", "Merriweather", "Lora", "Playfair Display",
  "Roboto Slab", "Bebas Neue", "Josefin Sans", "Quicksand", "Karla", "Libre Franklin", "Space Grotesk", "Urbanist",
] as const;
export type GoogleFont = (typeof GOOGLE_FONTS_PERMISES)[number];

const PAR_MINUSCULES = new Map(GOOGLE_FONTS_PERMISES.map((p) => [p.toLowerCase(), p]));

/** Nom de police reconnu (casse tolérée) → nom officiel ; inconnu → null. */
export function policePermise(nom: string | null | undefined): GoogleFont | null {
  if (!nom) return null;
  return PAR_MINUSCULES.get(nom.trim().toLowerCase().replace(/\s+/g, " ")) ?? null;
}

export const PREFIXE_FICHIER = "fichier:";
const ID_DOCUMENT = /^[a-z0-9]{10,40}$/;

export type Police = { type: "google"; nom: GoogleFont } | { type: "fichier"; documentId: string };

/** Valeur stockée (BrandKit.policeTitres / policeTexte) → police utilisable, ou null (police système). */
export function lirePolice(v: string | null | undefined): Police | null {
  if (!v) return null;
  if (v.startsWith(PREFIXE_FICHIER)) {
    const id = v.slice(PREFIXE_FICHIER.length);
    return ID_DOCUMENT.test(id) ? { type: "fichier", documentId: id } : null;
  }
  const nom = policePermise(v);
  return nom ? { type: "google", nom } : null;
}

/** URL de la feuille Google Fonts (graisses 400, 500, 600 — R24). */
export function urlGoogleFonts(noms: GoogleFont[]): string | null {
  const uniques = [...new Set(noms)];
  if (uniques.length === 0) return null;
  const familles = uniques.map((n) => `family=${encodeURIComponent(n).replace(/%20/g, "+")}:wght@400;500;600`).join("&");
  return `https://fonts.googleapis.com/css2?${familles}&display=swap`;
}

/** Famille CSS (avec repli système). */
export function familleCss(p: Police, nomFichier = "police-marque"): string {
  const nom = p.type === "google" ? p.nom : `${nomFichier}`;
  return `"${nom}", ui-sans-serif, system-ui, sans-serif`;
}

/** Signature d'un fichier woff2 (« wOF2 »). */
export function estWoff2(buf: Uint8Array): boolean {
  return buf.length > 4 && buf[0] === 0x77 && buf[1] === 0x4f && buf[2] === 0x46 && buf[3] === 0x32;
}
