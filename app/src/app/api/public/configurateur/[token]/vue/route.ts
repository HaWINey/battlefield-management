import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { reponseIndisponible } from "@/lib/organisation/statut";
import { journal } from "@/lib/journal";
import { estRobot } from "@/lib/soumission-vues";
import { compterVueConfigurateur } from "@/lib/configurateur-3d/serveur/flux";

export const dynamic = "force-dynamic";

/** Compteur d'ouvertures de la page client du configurateur. Jamais compté : un robot, ni quelqu'un de l'équipe connecté. */
async function _POST(request: Request, { params }: { params: { token: string } }) {
  const ua = request.headers.get("user-agent");
  if (estRobot(ua)) return NextResponse.json({ ok: true, compte: false });
  try {
    if (await auth()) return NextResponse.json({ ok: true, compte: false, equipe: true });
  } catch {
    /* session illisible = visiteur */
  }
  try {
    await compterVueConfigurateur(params.token);
    return NextResponse.json({ ok: true, compte: true });
  } catch (e) {
    journal.warn("[configurateur] ouverture non comptée :", (e as Error).message);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}

export async function POST(a0: Parameters<typeof _POST>[0], a1: Parameters<typeof _POST>[1]) {
  return dansOrgDeLigne("ConfigurateurPartage", "token", a1.params.token, () => _POST(a0, a1), () => reponseIndisponible(true));
}
