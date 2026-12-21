import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { reponseIndisponible } from "@/lib/organisation/statut";
import { journal } from "@/lib/journal";
import { estRobot } from "@/lib/soumission-vues";
import { limiteParFenetre } from "@/lib/securite/limite-base";
import { enregistrerSuivi } from "@/lib/configurateur-3d/serveur/flux";

export const dynamic = "force-dynamic";

/**
 * Suivi anonyme de la page client (ce qui est regardé et essayé, temps passé) : incréments envoyés toutes les 30 s
 * et à la fermeture. Robots et équipe connectée ignorés ; 120 envois par lien et par heure ; corps de 8 Ko au plus.
 */
async function _POST(request: Request, { params }: { params: { token: string } }) {
  if (estRobot(request.headers.get("user-agent"))) return NextResponse.json({ ok: true });
  try { if (await auth()) return NextResponse.json({ ok: true, equipe: true }); } catch { /* visiteur */ }
  const brut = await request.text().catch(() => "");
  if (!brut || brut.length > 8192) return NextResponse.json({ ok: false }, { status: 413 });
  const lim = await limiteParFenetre(`configurateur:suivi:${params.token.slice(0, 24)}`, 120, 3_600_000);
  if (!lim.ok) return NextResponse.json({ ok: false }, { status: 429 });
  try {
    await enregistrerSuivi(params.token, JSON.parse(brut));
    return NextResponse.json({ ok: true });
  } catch (e) {
    journal.warn("[configurateur] suivi non enregistré :", (e as Error).message);
    return NextResponse.json({ ok: false }, { status: 400 });
  }
}

export async function POST(a0: Parameters<typeof _POST>[0], a1: Parameters<typeof _POST>[1]) {
  return dansOrgDeLigne("ConfigurateurPartage", "token", a1.params.token, () => _POST(a0, a1), () => reponseIndisponible(true));
}
