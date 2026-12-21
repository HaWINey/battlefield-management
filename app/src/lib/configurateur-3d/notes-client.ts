/**
 * Notes et images du client (A1 + A2) : limites partagées par la page client (/c/[token]) et la route publique
 * d'envoi des choix, et vérification des notes reçues. Rien n'est écrit en base avant « Envoyer mes choix ».
 */

/** Notes au plus par envoi. */
export const MAX_NOTES_CLIENT = 20;
/** Notes du client au plus par lien (tous envois confondus). */
export const MAX_NOTES_PAR_LIEN = 100;
/** Caractères au plus par note. */
export const MAX_TEXTE_NOTE_CLIENT = 500;
/** Images de la galerie « Mes images » au plus (sur l'appareil et par envoi). */
export const MAX_IMAGES_GALERIE = 6;
/** Poids au plus d'une image de la galerie (JPEG réduit). */
export const MAX_IMAGE_GALERIE = 1_500_000;
/** Largeur des images de la galerie (px). */
export const LARGEUR_IMAGE_GALERIE = 1600;

/** Note posée par le client sur sa page, telle qu'elle part avec l'envoi. */
export interface NoteClient {
  x: number;
  y: number;
  z: number;
  texte: string;
  zoneId?: string | null;
  elementId?: string | null;
}

/** Erreur de vérification (message lisible par le client). */
export class NotesInvalides extends Error {}

const ID = /^[A-Za-z0-9_:.-]{1,80}$/;
const LIMITE_COORD = 100_000;

/**
 * Vérifie les notes reçues : liste de MAX_NOTES_CLIENT au plus, texte non vide de MAX_TEXTE_NOTE_CLIENT caractères au
 * plus, position finie et raisonnable (po), zone et élément = identifiants simples (sinon ignorés). Lève NotesInvalides.
 */
export function verifierNotesClient(brut: unknown): NoteClient[] {
  if (brut === undefined || brut === null || brut === "") return [];
  if (!Array.isArray(brut)) throw new NotesInvalides("Notes illisibles : rechargez la page.");
  if (brut.length > MAX_NOTES_CLIENT) throw new NotesInvalides(`${MAX_NOTES_CLIENT} notes au plus par envoi.`);
  return brut.map((n, i) => {
    const o = (n ?? {}) as Record<string, unknown>;
    const texte = typeof o.texte === "string" ? o.texte.trim() : "";
    if (!texte) throw new NotesInvalides(`La note ${i + 1} est vide.`);
    if (texte.length > MAX_TEXTE_NOTE_CLIENT) throw new NotesInvalides(`La note ${i + 1} est trop longue (${MAX_TEXTE_NOTE_CLIENT} caractères au plus).`);
    const [x, y, z] = [o.x, o.y, o.z].map((v) => (typeof v === "number" ? v : Number.NaN));
    if (![x, y, z].every((v) => Number.isFinite(v) && Math.abs(v) < LIMITE_COORD)) throw new NotesInvalides(`Position de la note ${i + 1} invalide : rechargez la page.`);
    const id = (v: unknown) => (typeof v === "string" && ID.test(v) ? v : null);
    return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, z: Math.round(z * 10) / 10, texte, zoneId: id(o.zoneId), elementId: id(o.elementId) };
  });
}

/** « 2 notes dans la 3D » / « 1 image » : pour l'activité, la tâche et le texto. */
export function pluriel(n: number, mot: string): string {
  return `${n} ${mot}${n > 1 ? "s" : ""}`;
}
