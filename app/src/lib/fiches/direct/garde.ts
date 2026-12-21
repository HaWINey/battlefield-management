import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { refusFonction } from "@/lib/acces/garde";
import { prismaOrg } from "@/lib/organisation/db";

/**
 * Garde commune des routes du direct (/api/fiches/direct/<ficheId>[/flux]) : session, rôle de Exemple (ADMIN, OFFICE ;
 * SUPERADMIN toujours admis), fonction « fiches » de l'organisation, et fiche de CETTE organisation (prismaOrg).
 * SERVEUR seulement.
 */
const ROLES = new Set(["SUPERADMIN", "ADMIN", "OFFICE"]);
const ID = /^[a-z0-9]{10,40}$/i;

export type AccesDirect = { ok: true; userId: string; nom: string; orgId: string } | { ok: false; reponse: Response };

const refus = (status: number, message: string): AccesDirect => ({ ok: false, reponse: NextResponse.json({ ok: false, message }, { status }) });

export async function accesDirect(req: Request, ficheId: string): Promise<AccesDirect> {
  const session = await auth();
  if (!session?.user?.id) return refus(401, "Non autorisé.");
  if (!ROLES.has(session.user.role)) return refus(403, "Accès refusé.");
  const r = await refusFonction("fiches", req);
  if (r) return { ok: false, reponse: r };
  if (typeof ficheId !== "string" || !ID.test(ficheId)) return refus(404, "Fiche introuvable.");
  const { db, orgId } = await prismaOrg();
  const f = await db.fichePiece.findUnique({ where: { id: ficheId }, select: { id: true } });
  if (!f) return refus(404, "Fiche introuvable.");
  const nom = (session.user.name ?? "").trim().split(/\s+/)[0] || (session.user.email ?? "").split("@")[0] || "Quelqu'un";
  return { ok: true, userId: session.user.id, nom: nom.slice(0, 40), orgId };
}
