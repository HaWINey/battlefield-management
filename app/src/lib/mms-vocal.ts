import { journal } from "@/lib/journal";

/**
 * Messages vocaux reçus par MMS (Twilio) : téléchargés puis transcrits par le
 * serveur Whisper du poste local (WHISPER_URL, modèle large-v3 sur la RTX 3060).
 *
 * Chaque transcription reçoit un score de fiabilité 0-100. Sous WHISPER_SEUIL
 * (défaut 65), ou si la transcription échoue, le message est marqué « PEU FIABLE »
 * / « impossible » : AUCUNE réponse automatique (lead ou partenaire), l'admin est alerté.
 */

export const SEUIL_FIABILITE = () => Number(process.env.WHISPER_SEUIL ?? "65") || 65;

type ParamsTwilio = Record<string, string>;

interface Media {
  url: string;
  type: string;
}

export function mediasMms(params: ParamsTwilio): Media[] {
  const n = Number(params.NumMedia ?? "0") || 0;
  const out: Media[] = [];
  for (let i = 0; i < n; i++) {
    const url = params[`MediaUrl${i}`];
    if (url) out.push({ url, type: (params[`MediaContentType${i}`] ?? "").toLowerCase() });
  }
  return out;
}

export const estAudio = (type: string) => type.startsWith("audio/");

export function contientVocal(params: ParamsTwilio): boolean {
  return mediasMms(params).some((m) => estAudio(m.type));
}

/** Le texte d'un message contient-il un vocal qu'on ne doit PAS utiliser pour répondre seul? */
export function vocalNonFiable(corps: string): boolean {
  return /Message vocal — transcription (PEU FIABLE|impossible)/.test(corps);
}

export interface Transcription {
  texte: string;
  fiabilite: number;
  dureeSec?: number;
}

export function libelleVocal(t: Transcription | null, seuil = SEUIL_FIABILITE()): string {
  if (!t) return "🎤 [Message vocal — transcription impossible, voir Twilio]";
  if (!t.texte.trim()) return `🎤 [Message vocal — transcription PEU FIABLE (${t.fiabilite}/100) : aucune parole reconnue]`;
  if (t.fiabilite < seuil) return `🎤 [Message vocal — transcription PEU FIABLE (${t.fiabilite}/100), à vérifier] « ${t.texte.trim()} »`;
  return `🎤 [Message vocal, transcription automatique — fiabilité ${t.fiabilite}/100] « ${t.texte.trim()} »`;
}

async function transcrire(m: Media): Promise<Transcription | null> {
  const url = process.env.WHISPER_URL;
  const cle = process.env.WHISPER_API_KEY;
  if (!url || !cle) {
    journal.warn("[mms-vocal] WHISPER_URL / WHISPER_API_KEY manquants");
    return null;
  }
  try {
    const sid = process.env.TWILIO_ACCOUNT_SID ?? "";
    const auth = "Basic " + Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN ?? ""}`).toString("base64");
    const rep = await fetch(m.url, { headers: { Authorization: auth }, signal: AbortSignal.timeout(30_000) });
    if (!rep.ok) throw new Error(`téléchargement Twilio ${rep.status}`);
    const audio = await rep.blob();
    const ext = m.type.split("/")[1]?.split(";")[0] || "bin";
    const form = new FormData();
    form.append("fichier", new Blob([await audio.arrayBuffer()], { type: m.type }), `vocal.${ext}`);
    // 5 min : repli sur le processeur du poste local si la carte graphique est occupée.
    const w = await fetch(`${url.replace(/\/$/, "")}/transcrire`, {
      method: "POST",
      headers: { Authorization: `Bearer ${cle}` },
      body: form,
      signal: AbortSignal.timeout(300_000),
    });
    if (!w.ok) throw new Error(`whisper ${w.status} ${(await w.text()).slice(0, 120)}`);
    const j = (await w.json()) as { texte?: string; fiabilite?: number; dureeSec?: number; appareil?: string; tempsSec?: number };
    journal.info(`[mms-vocal] transcrit (${j.dureeSec}s d'audio, ${j.appareil}, ${j.tempsSec}s) fiabilité ${j.fiabilite}`);
    return { texte: j.texte ?? "", fiabilite: Math.round(Number(j.fiabilite ?? 0)), dureeSec: j.dureeSec };
  } catch (e) {
    journal.error("[mms-vocal] transcription:", (e as Error).message);
    return null;
  }
}

/**
 * Texte complet du message : corps + transcription de chaque vocal + mention des
 * autres pièces jointes (images, etc.). `incertain` = au moins un vocal non fiable.
 */
export async function texteAvecVocaux(corps: string, params: ParamsTwilio): Promise<{ texte: string; incertain: boolean }> {
  const medias = mediasMms(params);
  const parties: string[] = corps ? [corps] : [];
  let incertain = false;
  for (const m of medias.filter((x) => estAudio(x.type))) {
    const t = await transcrire(m);
    const lib = libelleVocal(t);
    if (vocalNonFiable(lib)) incertain = true;
    parties.push(lib);
  }
  const autres = medias.filter((x) => !estAudio(x.type)).length;
  if (autres > 0) parties.push(`[${autres} pièce${autres > 1 ? "s" : ""} jointe${autres > 1 ? "s" : ""} MMS — voir Twilio]`);
  return { texte: parties.join(" "), incertain };
}
