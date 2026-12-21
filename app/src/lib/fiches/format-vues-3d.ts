/**
 * Format UNIQUE des vues 3D du dossier de plans, d'un bout à l'autre : le navigateur envoie du PNG,
 * la route n'accepte que du PNG, le serveur ré-encode en PNG, le PDF déclare du PNG.
 * Décision de l'admin (2026-10-09) : rendus à arêtes franches → PNG (sans perte), jamais de JPEG.
 * Le ré-encodage (dossier-vues.ts) ET le format déclaré au PDF (dossier-plans-pdf.tsx) lisent
 * CETTE constante : ils ne peuvent plus diverger (cf. le bug « SOI not found in JPEG »).
 */
export const FORMAT_VUES_3D = "png" as const;

/**
 * Les vues 3D d'une page, DANS CET ORDRE (capture, validation et PDF lisent cette liste) :
 * vue d'ensemble, puis la vue intérieure de l'écran, puis son miroir (côté opposé).
 * Étiquettes NEUTRES : la fiche sait où sont les portes et ouvertures, mais pas laquelle est
 * l'ENTRÉE, et les vues ne sont pas orientées vers une porte → on n'écrit pas « vers l'entrée ».
 */
export const LEGENDES_VUES_3D = ["Vue d'ensemble", "Vue intérieure 1 sur 2", "Vue intérieure 2 sur 2"] as const;
export const VUES_3D_PAR_PAGE = LEGENDES_VUES_3D.length;
