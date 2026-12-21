import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { reponseIndisponible } from "@/lib/organisation/statut";
import { journal } from "@/lib/journal";
import { ipPourLimite, limiteParFenetre } from "@/lib/securite/limite-base";
import { ajouterImageBrouillon, imageBrouillon } from "@/lib/configurateur-3d/serveur/brouillon";
import { ErreurConfigurateur } from "@/lib/configurateur-3d/serveur/service";
import { MAX_IMAGE_GALERIE } from "@/lib/configurateur-3d/notes-client";

export const dynamic = "force-dynamic";

/**
 * Image de la galerie « Mes images » gardée avec la progression du client (A3).
 * GET : l'image (autre appareil du client). POST (corps = l'image, JPEG ou PNG de 1,5 Mo au plus ; `?source=vue|realiste&le=<ms>`) :
 * téléversement. 6 images actives au plus par lien ; 30 téléversements par lien et 60 par adresse IP par heure.
 * Rien n'est mis au dossier du client avant « Envoyer mes choix ». Équipe connectée : rien d'enregistré.
 */
async function _GET(_request: Request, { params }: { params: { token: string; id: string } }) {
  const im = await imageBrouillon(params.token, params.id).catch(() => null);
  if (!im) return NextResponse.json({ erreur: "Introuvable" }, { status: 404 });
  return new NextResponse(new Uint8Array(im.octets), { headers: { "Content-Type": im.type, "Cache-Control": "private, max-age=3600" } });
}

async function _POST(request: Request, { params }: { params: { token: string; id: string } }) {
  try { if (await auth()) return NextResponse.json({ ok: true, equipe: true }); } catch { /* visiteur */ }
  const longueur = Number(request.headers.get("content-length") ?? 0);
  if (longueur > MAX_IMAGE_GALERIE) return NextResponse.json({ erreur: "Image trop lourde (1,5 Mo au plus)." }, { status: 413 });
  const ip = ipPourLimite(request);
  const [parIp, parLien] = await Promise.all([
    limiteParFenetre(`configurateur:brouillon-image:ip:${ip}`, 60, 3_600_000),
    limiteParFenetre(`configurateur:brouillon-image:${params.token.slice(0, 24)}`, 30, 3_600_000),
  ]);
  if (!parIp.ok || !parLien.ok) return NextResponse.json({ erreur: "Trop d'images en peu de temps." }, { status: 429 });
  const octets = Buffer.from(await request.arrayBuffer().catch(() => new ArrayBuffer(0)));
  if (!octets.length || octets.length > MAX_IMAGE_GALERIE) return NextResponse.json({ erreur: "Image trop lourde (1,5 Mo au plus)." }, { status: 413 });
  const u = new URL(request.url);
  try {
    await ajouterImageBrouillon(params.token, params.id, { source: u.searchParams.get("source"), le: Number(u.searchParams.get("le")) }, octets);
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof ErreurConfigurateur) return NextResponse.json({ erreur: e.message }, { status: 400 });
    journal.warn("[configurateur] image du brouillon non enregistrée :", (e as Error).message);
    return NextResponse.json({ erreur: "Enregistrement impossible pour le moment." }, { status: 500 });
  }
}

export async function GET(a0: Parameters<typeof _GET>[0], a1: Parameters<typeof _GET>[1]) {
  return dansOrgDeLigne("ConfigurateurPartage", "token", a1.params.token, () => _GET(a0, a1), () => reponseIndisponible(true));
}
export async function POST(a0: Parameters<typeof _POST>[0], a1: Parameters<typeof _POST>[1]) {
  return dansOrgDeLigne("ConfigurateurPartage", "token", a1.params.token, () => _POST(a0, a1), () => reponseIndisponible(true));
}
