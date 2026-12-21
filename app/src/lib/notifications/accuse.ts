/**
 * Messages entrants qui ne demandent RIEN à l'admin (2026-11-20, « trop de textos pour rien ») :
 * remerciements, « ok », emojis seuls, réactions iMessage / Android (« a attribué la mention « Adore » à … »,
 * « Loved “…” », « A aimé « … » »). Ils restent dans la fiche ; seule l'alerte texto est retirée.
 */
import { estReactionImessage } from "@/lib/partenaires/reactions";

const MOTS = new Set([
  "merci", "merci beaucoup", "merci bcp", "mercii", "merci!", "thanks", "thank you", "thx", "ok", "okay", "oki", "parfait",
  "super", "génial", "genial", "top", "d'accord", "daccord", "dac", "ça marche", "ca marche", "c'est noté", "noté", "bien reçu",
  "reçu", "recu", "bonne journée", "bonne soirée", "bonne fin de semaine", "à bientôt", "a bientot", "oui merci", "ok merci",
  "parfait merci", "super merci", "merci à vous", "merci a vous", "merci à toi", "cool", "nice", "yes", "oui", "👍",
]);

export function estAccuseSansAction(texte: string | null | undefined): boolean {
  const t = (texte ?? "").trim();
  if (!t) return true;
  if (estReactionImessage(t)) return true;
  // Emojis / ponctuation seulement.
  if (!/[\p{L}\p{N}]/u.test(t)) return true;
  const n = t
    .toLowerCase()
    .replace(/[\p{Extended_Pictographic}️‍]/gu, "")
    .replace(/[.!?,;:…\s]+$/u, "")
    .replace(/\s+/g, " ")
    .trim();
  return MOTS.has(n) || MOTS.has(n.replace(/[!.]+/g, ""));
}
