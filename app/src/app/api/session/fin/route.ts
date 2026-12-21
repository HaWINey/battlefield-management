import { NextResponse, type NextRequest } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Fin de session d'une entreprise suspendue ou fermée (module 13 R15/R17) : efface le témoin de session et renvoie à
 * la page de connexion avec la raison (message clair). Sans danger : n'efface que la session de celui qui l'appelle.
 */
export function GET(req: NextRequest) {
  const r = req.nextUrl.searchParams.get("raison");
  const raison = r === "fermee" || r === "acces" || r === "expiree" ? r : "suspendue";
  const res = new NextResponse(null, { status: 303, headers: { Location: `/login?raison=${raison}` } });
  for (const c of req.cookies.getAll()) {
    if (!/authjs\.session-token/.test(c.name)) continue;
    res.cookies.set(c.name, "", { maxAge: 0, path: "/", httpOnly: true, sameSite: "lax", secure: c.name.startsWith("__Secure-") });
  }
  return res;
}
