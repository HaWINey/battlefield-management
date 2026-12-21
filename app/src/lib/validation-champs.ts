import { z } from "zod";

/**
 * Courriel FACULTATIF d'un formulaire : vide accepté, sinon un vrai courriel.
 * Remplace `z.string().email(msg).optional().or(z.literal(""))` : avec `.or()`, zod renvoyait
 * « Invalid input » au lieu du message (« Courriel invalide »), sans dire quel champ bloquait
 * (signalé par l'admin le 2026-11-17 : « Invalid input des fois quand on modifie un client »).
 */
export function courrielFacultatif(message = "Courriel invalide") {
  return z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || z.string().email().safeParse(v).success, { message });
}
