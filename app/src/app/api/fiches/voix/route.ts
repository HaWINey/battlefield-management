import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { refusFonction } from "@/lib/acces/garde";
import { verifierLimite } from "@/lib/rate-limit";
import { transcrireExtrait } from "@/lib/fiches/voix/whisper";
import { interpreter } from "@/lib/fiches/voix/commandes";
import type { UniteDictee } from "@/lib/fiches/voix/nombres";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 40;

/**
 * Commande vocale du relevé (plan § 5) : reçoit un COURT extrait audio (« appuyer pour parler »), le fait transcrire
 * par le Whisper du poste local et renvoie { ok, texte, fiabilite, commande }. N'ÉCRIT RIEN : c'est l'écran du croquis qui
 * applique la commande, par sa sauvegarde habituelle.
 *
 * Corps : multipart « audio » (webm/opus de Chrome, mp4/aac de Safari iOS, ogg, wav), « uniteNue » facultatif
 * (po | pi | mm | cm | m). Plafonds : 1 Mo, 15 s d'audio annoncé par l'appareil (« dureeMs »).
 * poste local éteint ou injoignable : 200 { ok: false, indisponible: true, message: "Voix indisponible…" } — jamais de 500.
 */
const ROLES = new Set(["SUPERADMIN", "ADMIN", "OFFICE"]);
const TAILLE_MAX = 1024 * 1024;
const DUREE_MAX_MS = 15_000;
const TYPES = /^audio\/(webm|mp4|x-m4a|m4a|aac|ogg|wav|x-wav|mpeg)(;.*)?$/i;
const UNITES: readonly UniteDictee[] = ["po", "pi", "mm", "cm", "m"];
const EXTENSION: Record<string, string> = { webm: "webm", mp4: "m4a", "x-m4a": "m4a", m4a: "m4a", aac: "aac", ogg: "ogg", wav: "wav", "x-wav": "wav", mpeg: "mp3" };

const indisponible = (message: string) => NextResponse.json({ ok: false, indisponible: true, message });

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user?.id) return NextResponse.json({ ok: false, message: "Non autorisé." }, { status: 401 });
  if (!ROLES.has(session.user.role)) return NextResponse.json({ ok: false, message: "Accès refusé." }, { status: 403 });
  const refus = await refusFonction("fiches", req);
  if (refus) return refus;
  // 40 commandes par minute et 600 par heure : largement assez pour dicter, pas assez pour abuser du poste local.
  if (!verifierLimite(`voix:min:${session.user.id}`, 40, 60_000).ok || !verifierLimite(`voix:h:${session.user.id}`, 600, 3600_000).ok) {
    return NextResponse.json({ ok: false, message: "Trop de commandes vocales en peu de temps : attendez un instant." }, { status: 429 });
  }
  const longueur = Number(req.headers.get("content-length") ?? "0");
  if (longueur > TAILLE_MAX + 16_384) return NextResponse.json({ ok: false, message: "Extrait trop long : parlez moins de 15 secondes." }, { status: 413 });

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ ok: false, message: "Envoi invalide." }, { status: 400 });
  }
  const audio = form.get("audio");
  if (!(audio instanceof Blob) || audio.size === 0) return NextResponse.json({ ok: false, message: "Aucun son reçu." }, { status: 400 });
  if (audio.size > TAILLE_MAX) return NextResponse.json({ ok: false, message: "Extrait trop long : parlez moins de 15 secondes." }, { status: 413 });
  const type = (audio.type || "").toLowerCase();
  const m = TYPES.exec(type);
  if (!m) return NextResponse.json({ ok: false, message: "Format de son non reconnu." }, { status: 415 });
  const duree = Number(form.get("dureeMs") ?? "0");
  if (Number.isFinite(duree) && duree > DUREE_MAX_MS + 1000) return NextResponse.json({ ok: false, message: "Extrait trop long : parlez moins de 15 secondes." }, { status: 413 });
  const u = String(form.get("uniteNue") ?? "po") as UniteDictee;
  const uniteNue = UNITES.includes(u) ? u : "po";

  const r = await transcrireExtrait(new Blob([await audio.arrayBuffer()], { type }), `commande.${EXTENSION[m[1].toLowerCase()] ?? "bin"}`);
  if (!r.ok) {
    if (r.raison === "illisible") return NextResponse.json({ ok: false, message: "Son illisible : réessayez en parlant près du téléphone." });
    return indisponible(r.raison === "non_configure"
      ? "Voix indisponible : la transcription n'est pas configurée. Utilisez les boutons."
      : "Voix indisponible : le serveur de transcription ne répond pas. Utilisez les boutons.");
  }
  const { texte, fiabilite } = r.transcription;
  return NextResponse.json({ ok: true, texte, fiabilite, commande: interpreter(texte, { uniteNue }) });
}
