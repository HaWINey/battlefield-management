import { NextResponse } from "next/server";
import { auth } from "@/auth";
import type { Role } from "@prisma/client";
import { envoiFichierPermis } from "@/lib/securite/acces-projet";
import { commencerEnvoi, ErreurEnvoi, lireLiens } from "@/lib/fichiers/televersement";
import { prismaOrg } from "@/lib/organisation/db";
import { dejaRecu, lireIdClient, MESSAGE_AUTRE } from "@/lib/hors-ligne/serveur";

/**
 * Début d'un gros envoi : { nom, taille, type, liens, idClient? } → { id, tailleMorceau }.
 * idClient déjà reçu (lot 5, L5-02) → { ok, deja: true, id: <Document>, storedName } : rien à renvoyer.
 */
export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const corps = (await request.json().catch(() => null)) as { nom?: unknown; taille?: unknown; type?: unknown; liens?: Record<string, unknown>; idClient?: unknown } | null;
  if (!corps) return NextResponse.json({ error: "Requête invalide" }, { status: 400 });
  const liens = lireLiens((cle) => corps.liens?.[cle]);
  if (!(await envoiFichierPermis({ id: session.user.id, role: session.user.role as Role }, liens))) return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
  const lu = lireIdClient(corps.idClient);
  if (!lu.ok) return NextResponse.json({ error: lu.erreur }, { status: 400 });
  if (lu.idClient) {
    const { db } = await prismaOrg();
    const d = await dejaRecu(db, "document", lu.idClient, session.user.id);
    if (d.etat === "autre") return NextResponse.json({ error: MESSAGE_AUTRE }, { status: 409 });
    if (d.etat === "deja") {
      const existant = await db.document.findUnique({ where: { id: d.id }, select: { cheminFichier: true } });
      return NextResponse.json({ ok: true, deja: true, id: d.id, storedName: existant?.cheminFichier ?? null });
    }
  }
  try {
    const r = await commencerEnvoi({
      nom: corps.nom,
      taille: corps.taille,
      type: corps.type,
      liens,
      userId: session.user.id,
      idClient: lu.idClient,
    });
    return NextResponse.json(r);
  } catch (e) {
    if (e instanceof ErreurEnvoi) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
