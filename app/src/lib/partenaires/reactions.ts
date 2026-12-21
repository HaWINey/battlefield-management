/**
 * Messages entrants qui ne sont PAS des réponses à traiter :
 *  - réaction iMessage (« a attribué la mention « Adore » à « … » », « A aimé « … » », « Loved “…” »)
 *    → l'IA n'a rien à y répondre (bug Dudemaine du 2026-11-06 : « réponse de l'IA illisible »);
 *  - avis de réservation envoyé par l'outil de prise de rendez-vous du partenaire
 *    (Zoho Bookings « Customer Info … Booking ID ») → pas une réponse humaine (Julie Gagnon, 2026-11-05).
 */

const REACTION_FR =
  /^(?:a attribué la mention|a retiré la mention|a réagi(?: avec)?|a retiré|a aimé|a adoré|n'a pas aimé|n’a pas aimé|a ri de|a mis en évidence|a souligné|a mis en doute|a remis en question)(?=\s)[^\n]{0,40}?[«“"]/iu;
const REACTION_EN = /^(?:loved|liked|disliked|laughed at|emphasized|questioned|reacted\b[^\n]{0,30}? to|removed a\b[^\n]{0,30}? from)\s+[“"«]/iu;

export function estReactionImessage(corps: string): boolean {
  const t = corps.trim();
  if (t.length > 1200) return false;
  return REACTION_FR.test(t) || REACTION_EN.test(t);
}

export function estAvisReservation(corps: string): boolean {
  const t = corps.slice(0, 3000);
  if (/zb-email-notification/i.test(t)) return true;
  return /Booking ID\s*:/i.test(t) && /Customer Info|Contact Number\s*:/i.test(t);
}
