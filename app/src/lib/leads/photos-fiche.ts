/**
 * Photos d'un lead montrées dans sa fiche (2026-11-27, l'admin : « ça serait cool qu'on voie les photos dans la fiche »).
 *
 * Les photos envoyées par le client (MMS, Messenger, Instagram) et celles ajoutées par l'équipe sont des `Document`
 * du lead ; avant, la fiche ne les montrait nulle part et le fil des textos disait seulement
 * « [1 pièce jointe MMS — voir Twilio] ». Module PUR : le rapprochement photo ↔ texto se fait par l'heure (la photo
 * d'un MMS est rangée quelques secondes après son message).
 */

export interface PhotoLead {
  id: string;
  nom: string;
  /** ISO. */
  date: string;
  /** Note de l'équipe sur la photo. */
  note?: string | null;
}

/** Marque laissée dans le texto par le webhook Twilio quand le message a des pièces jointes. */
export const MARQUE_MMS = /\s*\[\d+ pièces? jointes? MMS — voir Twilio\]/;

/** Délai maximal entre un MMS et le rangement de sa photo (téléchargement de Twilio compris). */
const DELAI_MAX_MS = 5 * 60_000;

/**
 * Photos de chaque texto entrant avec pièce jointe : une photo reçue par texto (`parTexto`) va au DERNIER MMS reçu
 * avant elle, dans les 5 minutes. Retourne id du message → photos (dans l'ordre).
 */
export function photosParMessage(
  messages: { id: string; direction: string; body: string; createdAt: Date }[],
  photos: (PhotoLead & { parTexto: boolean })[],
): Map<string, PhotoLead[]> {
  const mms = messages.filter((m) => m.direction === "INBOUND" && MARQUE_MMS.test(m.body)).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const out = new Map<string, PhotoLead[]>();
  for (const p of photos) {
    if (!p.parTexto) continue;
    const t = Date.parse(p.date);
    let cible: (typeof mms)[number] | null = null;
    for (const m of mms) {
      if (m.createdAt.getTime() <= t) cible = m;
      else break;
    }
    if (!cible || t - cible.createdAt.getTime() > DELAI_MAX_MS) continue;
    const { parTexto: _parTexto, ...photo } = p;
    out.set(cible.id, [...(out.get(cible.id) ?? []), photo]);
  }
  return out;
}

/** Texte du texto sans la marque « voir Twilio » quand ses photos sont affichées dessous. */
export function texteSansMarqueMms(body: string): string {
  return body.replace(MARQUE_MMS, "").trim();
}
