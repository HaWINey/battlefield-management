import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { reponseIndisponible } from "@/lib/organisation/statut";
import { journal } from "@/lib/journal";
import { estRobot } from "@/lib/soumission-vues";
import { ipPourLimite, limiteParFenetre } from "@/lib/securite/limite-base";
import { brouillonPourPage, sauverBrouillon } from "@/lib/configurateur-3d/serveur/brouillon";
import { ErreurConfigurateur } from "@/lib/configurateur-3d/serveur/service";
import { MAX_BROUILLON } from "@/lib/configurateur-3d/brouillon-client";

export const dynamic = "force-dynamic";

/**
 * Progression du client (A3) : GET = brouillon gardé du lien ; POST = sauvegarde automatique (fusion « le plus récent
 * par élément »), renvoie le brouillon fusionné. Ce n'est PAS un envoi : rien ne part à l'équipe.
 * Garde-fous (comme /choix) : jeton = accès, robots ignorés, équipe connectée en lecture seule, corps de 350 Ko au plus,
 * 240 sauvegardes par lien et par heure (en base), 600 par adresse IP et par heure.
 */
async function _GET(_request: Request, { params }: { params: { token: string } }) {
  const b = await brouillonPourPage(params.token).catch(() => null);
  if (!b) return NextResponse.json({ erreur: "Ce lien n'est plus valide." }, { status: 404 });
  return NextResponse.json({ ok: true, ...b }, { headers: { "Cache-Control": "no-store" } });
}

async function _POST(request: Request, { params }: { params: { token: string } }) {
  if (estRobot(request.headers.get("user-agent"))) return NextResponse.json({ ok: true, ignore: true });
  const longueur = Number(request.headers.get("content-length") ?? 0);
  if (longueur > MAX_BROUILLON + 10_000) return NextResponse.json({ erreur: "Progression trop volumineuse." }, { status: 413 });
  const brut = await request.text().catch(() => "");
  if (!brut || brut.length > MAX_BROUILLON + 10_000) return NextResponse.json({ erreur: "Progression trop volumineuse." }, { status: 413 });
  const ip = ipPourLimite(request);
  const [parIp, parLien] = await Promise.all([
    limiteParFenetre(`configurateur:brouillon:ip:${ip}`, 600, 3_600_000),
    limiteParFenetre(`configurateur:brouillon:${params.token.slice(0, 24)}`, 240, 3_600_000),
  ]);
  if (!parIp.ok || !parLien.ok) return NextResponse.json({ erreur: "Trop de sauvegardes en peu de temps." }, { status: 429 });
  let recu: unknown;
  try { recu = JSON.parse(brut); } catch { return NextResponse.json({ erreur: "Progression illisible." }, { status: 400 }); }
  let equipe = false;
  try { equipe = !!(await auth()); } catch { /* visiteur */ }
  try {
    const r = await sauverBrouillon(params.token, recu, { lectureSeule: equipe });
    return NextResponse.json({ ok: true, ...r, ...(equipe ? { equipe: true } : {}) });
  } catch (e) {
    if (e instanceof ErreurConfigurateur) return NextResponse.json({ erreur: e.message }, { status: 400 });
    journal.warn("[configurateur] brouillon non enregistré :", (e as Error).message);
    return NextResponse.json({ erreur: "Sauvegarde impossible pour le moment." }, { status: 500 });
  }
}

export async function GET(a0: Parameters<typeof _GET>[0], a1: Parameters<typeof _GET>[1]) {
  return dansOrgDeLigne("ConfigurateurPartage", "token", a1.params.token, () => _GET(a0, a1), () => reponseIndisponible(true));
}
export async function POST(a0: Parameters<typeof _POST>[0], a1: Parameters<typeof _POST>[1]) {
  return dansOrgDeLigne("ConfigurateurPartage", "token", a1.params.token, () => _POST(a0, a1), () => reponseIndisponible(true));
}
