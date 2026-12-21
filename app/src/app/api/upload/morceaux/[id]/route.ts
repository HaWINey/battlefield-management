import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { abandonnerEnvoi, ErreurEnvoi, recevoirMorceau, terminerEnvoi } from "@/lib/fichiers/televersement";

function reponseErreur(e: unknown) {
  if (e instanceof ErreurEnvoi) return NextResponse.json({ error: e.message }, { status: e.status });
  throw e;
}

/** Un morceau : PUT ?i=<n°>, corps = octets bruts (8 Mo au plus). */
export async function PUT(request: Request, { params }: { params: { id: string } }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const index = Number(new URL(request.url).searchParams.get("i"));
  try {
    const contenu = Buffer.from(await request.arrayBuffer());
    return NextResponse.json(await recevoirMorceau(params.id, session.user.id, index, contenu));
  } catch (e) {
    return reponseErreur(e);
  }
}

/** Fin : taille vérifiée, fichier rangé, Document créé. */
export async function POST(_request: Request, { params }: { params: { id: string } }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  try {
    const doc = await terminerEnvoi(params.id, session.user.id);
    return NextResponse.json({ ok: true, id: doc.id, storedName: doc.cheminFichier });
  } catch (e) {
    return reponseErreur(e);
  }
}

/** Abandon (erreur ou annulation) : fichier temporaire effacé. */
export async function DELETE(_request: Request, { params }: { params: { id: string } }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  try {
    await abandonnerEnvoi(params.id, session.user.id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return reponseErreur(e);
  }
}
