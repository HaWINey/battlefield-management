import { refusFonction } from "@/lib/acces/garde";
import { NextResponse } from "next/server";
import type { Role } from "@prisma/client";
import { auth } from "@/auth";
import { prismaOrg } from "@/lib/organisation/db";
import { cleTeleversement, stockage } from "@/lib/storage";
import { niveau } from "@/lib/securite/permissions";
import { projetVisible } from "@/lib/securite/acces-projet";

/** Segment d'adresse décodé (« %2F » d'un nom encodé) ; malformé → tel quel. */
function decoder(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/**
 * Photo de pointage (entrée ou sortie). Le nom doit être celui d'une photo de pointage enregistrée
 * (avant : n'importe quel fichier téléversé était servi à toute session). Matrice R10 « terrain » :
 * TERRAIN = ses propres pointages ; chargé de projet = pointages de ses projets ; refusé sans niveau.
 */
export async function GET(
  _request: Request,
  { params }: { params: { name: string[] } },
) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }
  const refusAcces = await refusFonction("pointage", _request); // module 13 R6
  if (refusAcces) return refusAcces;
  const { db } = await prismaOrg();
  const user = { id: session.user.id, role: session.user.role as Role };
  const n = niveau(user.role, "terrain");
  const introuvable = () => NextResponse.json({ error: "Introuvable" }, { status: 404 });
  if (!n) return introuvable();
  try {
    // Attrape-tout : « punch-….jpg » (Exemple) ou « <organizationId>/punch-….jpg » (étape 7 R7).
    const cle = cleTeleversement(params.name.map(decoder).join("/"));
    const entree = await db.timeClockEntry.findFirst({
      where: { OR: [{ clockInPhoto: cle }, { clockOutPhoto: cle }] },
      select: { projectId: true, resource: { select: { userId: true } } },
    });
    if (!entree) return introuvable();
    if (n === "soi" && entree.resource.userId !== user.id) return introuvable();
    if (!(await projetVisible(user, entree.projectId))) return introuvable();
    const data = await stockage().get(cle);
    return new NextResponse(new Uint8Array(data), {
      headers: {
        "Content-Type": "image/jpeg",
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch {
    return introuvable();
  }
}
