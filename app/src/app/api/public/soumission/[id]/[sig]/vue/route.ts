import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { verifyQuoteToken } from "@/lib/public-link";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { reponseIndisponible } from "@/lib/organisation/statut";
import { journal } from "@/lib/journal";
import { enregistrerVueSoumission, estRobot } from "@/lib/soumission-vues";

export const dynamic = "force-dynamic";

/**
 * L4-13 : témoin « navigateur de l'équipe ». Posé quand quelqu'un de l'équipe connecté au CRM ouvre un lien de
 * soumission ; ensuite ce navigateur n'est plus jamais compté, même déconnecté. Aucun témoin n'est posé chez un client
 * (rien ne le suit). Le témoin n'est pas un secret : le forger ne fait que retirer ses propres ouvertures du compteur.
 */
const TEMOIN_EQUIPE = "operatrice_equipe";

function aLeTemoinEquipe(request: Request): boolean {
  const brut = request.headers.get("cookie") ?? "";
  return brut.split(";").some((c) => {
    const [nom, ...valeur] = c.trim().split("=");
    return nom === TEMOIN_EQUIPE && valeur.join("=") === "1";
  });
}

/**
 * Compteur d'ouvertures du lien de soumission (envoyé par la page publique, une fois par affichage).
 * Lien signé = accès. Jamais compté : un robot / aperçu de lien, quelqu'un de l'équipe connecté au CRM, ni un
 * navigateur qui porte le témoin de l'équipe.
 */
async function _POST(request: Request, { params }: { params: { id: string; sig: string } }) {
  if (!verifyQuoteToken(params.id, params.sig)) return NextResponse.json({ error: "Lien invalide" }, { status: 403 });
  const ua = request.headers.get("user-agent");
  if (estRobot(ua)) return NextResponse.json({ ok: true, compte: false });
  if (aLeTemoinEquipe(request)) return NextResponse.json({ ok: true, compte: false, equipe: true });
  try {
    if (await auth()) {
      const res = NextResponse.json({ ok: true, compte: false, equipe: true });
      res.cookies.set(TEMOIN_EQUIPE, "1", { httpOnly: true, secure: true, sameSite: "lax", path: "/api/public/soumission", maxAge: 365 * 24 * 60 * 60 });
      return res;
    }
  } catch {
    /* session illisible = visiteur */
  }
  try {
    const compte = await enregistrerVueSoumission(params.id, ua);
    return NextResponse.json({ ok: true, compte });
  } catch (e) {
    journal.warn("[soumission] ouverture non comptée :", (e as Error).message);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}

export async function POST(a0: Parameters<typeof _POST>[0], a1: Parameters<typeof _POST>[1]) {
  return dansOrgDeLigne("Quote", "id", a1.params.id, () => _POST(a0, a1), () => reponseIndisponible(true));
}
