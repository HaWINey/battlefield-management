import { journal } from "@/lib/journal";

/**
 * Transcription d'un COURT extrait audio (commande vocale du relevé) par le serveur Whisper du poste local.
 * SERVEUR seulement. Même chemin que lib/mms-vocal.ts : POST `${WHISPER_URL}/transcrire`, multipart « fichier »,
 * en-tête `Authorization: Bearer ${WHISPER_API_KEY}` ; réponse { texte, langue, langueProba, dureeSec, fiabilite, … }.
 *
 * Pourquoi pas la fonction de mms-vocal.ts : elle n'est pas exportée et elle TÉLÉCHARGE d'abord le média chez Twilio
 * (identifiants Twilio, délai de 5 min pour un vocal long). Ici l'audio est déjà en main et l'attente est courte
 * (on parle en tenant le ruban). Factorisation proposée dans integration/I.md : extraire de mms-vocal.ts une
 * `envoyerAWhisper(blob, nom, delaiMs)` que les deux appellent.
 */
export interface TranscriptionCourte {
  texte: string;
  fiabilite: number;
  langue: string | null;
  dureeSec: number | null;
}

export type ResultatWhisper =
  | { ok: true; transcription: TranscriptionCourte }
  | { ok: false; raison: "non_configure" | "injoignable" | "refuse" | "illisible" };

/** Délai court : au-delà, la personne a déjà tapé la mesure. Le poste local peut retomber sur le processeur (plus lent). */
export const DELAI_WHISPER_MS = 25_000;

export async function transcrireExtrait(audio: Blob, nomFichier: string, delaiMs = DELAI_WHISPER_MS): Promise<ResultatWhisper> {
  const url = process.env.WHISPER_URL;
  const cle = process.env.WHISPER_API_KEY;
  if (!url || !cle) return { ok: false, raison: "non_configure" };
  const form = new FormData();
  form.append("fichier", audio, nomFichier);
  let rep: Response;
  try {
    rep = await fetch(`${url.replace(/\/$/, "")}/transcrire`, {
      method: "POST",
      headers: { Authorization: `Bearer ${cle}` },
      body: form,
      signal: AbortSignal.timeout(delaiMs),
    });
  } catch (e) {
    journal.warn("[voix] Whisper injoignable :", (e as Error).message);
    return { ok: false, raison: "injoignable" };
  }
  if (rep.status === 422 || rep.status === 400) return { ok: false, raison: "illisible" };
  if (!rep.ok) {
    journal.warn(`[voix] Whisper a répondu ${rep.status}`);
    return { ok: false, raison: rep.status === 401 ? "refuse" : "injoignable" };
  }
  try {
    const j = (await rep.json()) as { texte?: unknown; fiabilite?: unknown; langue?: unknown; dureeSec?: unknown };
    return {
      ok: true,
      transcription: {
        texte: typeof j.texte === "string" ? j.texte.trim().slice(0, 500) : "",
        fiabilite: Math.max(0, Math.min(100, Math.round(Number(j.fiabilite ?? 0)) || 0)),
        langue: typeof j.langue === "string" ? j.langue : null,
        dureeSec: typeof j.dureeSec === "number" ? j.dureeSec : null,
      },
    };
  } catch {
    return { ok: false, raison: "injoignable" };
  }
}
