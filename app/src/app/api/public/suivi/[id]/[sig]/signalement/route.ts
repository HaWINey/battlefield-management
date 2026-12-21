import { NextResponse } from "next/server";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { reponseIndisponible } from "@/lib/organisation/statut";
import { verifyProjectToken } from "@/lib/public-link";
import { journal } from "@/lib/journal";
import { ipPourLimite, limiteParFenetre } from "@/lib/securite/limite-base";
import { recevoirSignalement } from "@/lib/configurateur-3d/serveur/signalement";
import { LIMITE_IP_HEURE, LIMITE_PROJET_JOUR, MAX_PHOTO_SIGNALEMENT, MAX_PHOTOS_SIGNALEMENT, MAX_TEXTE_SIGNALEMENT, SignalementInvalide } from "@/lib/configurateur-3d/signalement";
import { ErreurConfigurateur } from "@/lib/configurateur-3d/serveur/service";

export const dynamic = "force-dynamic";

const non = (erreur: string, status: number) => NextResponse.json({ erreur }, { status, headers: { "Cache-Control": "no-store" } });

/**
 * « Signaler un problème » (J2) depuis la page de suivi : texte, endroit touché dans la 3D (`element`, JSON) et
 * jusqu'à 3 photos (`photo0`…`photo2`, JPEG/PNG de 1,5 Mo au plus). Accès : jeton HMAC du PROJET. Limites : 6 envois
 * par adresse IP et par heure, 5 par projet et par jour (en base). Crée une demande de service (/service) ; aucun prix.
 */
async function _POST(request: Request, { params }: { params: { id: string; sig: string } }) {
  const ip = ipPourLimite(request);
  const parIp = await limiteParFenetre(`signalement:ip:${ip}`, LIMITE_IP_HEURE, 3_600_000);
  if (!parIp.ok) return non("Trop d'envois en peu de temps : réessayez plus tard, ou appelez-nous.", 429);
  const longueur = Number(request.headers.get("content-length") ?? 0);
  if (longueur > MAX_PHOTOS_SIGNALEMENT * MAX_PHOTO_SIGNALEMENT + 50_000) return non("Envoi trop volumineux.", 413);
  let fd: FormData;
  try {
    fd = await request.formData();
  } catch {
    return non("Envoi illisible.", 400);
  }
  const texte = String(fd.get("texte") ?? "");
  if (texte.length > MAX_TEXTE_SIGNALEMENT * 2) return non("Description trop longue.", 413);
  let element: unknown = null;
  const brut = fd.get("element");
  if (typeof brut === "string" && brut) {
    if (brut.length > 2000) return non("Envoi illisible.", 400);
    try { element = JSON.parse(brut); } catch { return non("Envoi illisible.", 400); }
  }
  if (fd.get(`photo${MAX_PHOTOS_SIGNALEMENT}`)) return non(`${MAX_PHOTOS_SIGNALEMENT} photos au plus.`, 413);
  const photos: Buffer[] = [];
  for (let i = 0; i < MAX_PHOTOS_SIGNALEMENT; i++) {
    const f = fd.get(`photo${i}`);
    if (!f || typeof f !== "object" || !("arrayBuffer" in f)) continue;
    if ((f as Blob).size > MAX_PHOTO_SIGNALEMENT) return non("Photo trop lourde (1,5 Mo au plus).", 413);
    photos.push(Buffer.from(await (f as Blob).arrayBuffer()));
  }
  // par projet : compté après la lecture (un envoi illisible ne consomme rien)
  const parProjet = await limiteParFenetre(`signalement:projet:${params.id}`, LIMITE_PROJET_JOUR, 86_400_000);
  if (!parProjet.ok) return non("Plusieurs demandes déjà reçues aujourd'hui pour ce projet : nous vous rappelons. Pour une urgence, appelez-nous.", 429);
  try {
    const r = await recevoirSignalement(params.id, { texte, element, photos });
    return NextResponse.json({ ok: true, numero: r.numero }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof SignalementInvalide || e instanceof ErreurConfigurateur) return non(e.message, 400);
    journal.error("[signalement] page de suivi :", e);
    return non("Envoi impossible pour le moment. Réessayez dans un instant, ou appelez-nous.", 500);
  }
}

export async function POST(a0: Parameters<typeof _POST>[0], a1: Parameters<typeof _POST>[1]) {
  if (!verifyProjectToken(a1.params.id, a1.params.sig)) return non("Lien invalide", 403);
  return dansOrgDeLigne("Project", "id", a1.params.id, () => _POST(a0, a1), () => reponseIndisponible());
}
