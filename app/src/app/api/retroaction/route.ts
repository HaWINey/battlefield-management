import { NextResponse } from "next/server";
import { currentUser } from "@/lib/session";
import { getOrgId } from "@/lib/organisation/contexte";
import { limiteParFenetre } from "@/lib/securite/limite-base";
import { creerRetroaction, RetroactionRefusee } from "@/lib/retroaction/retroaction";

export const dynamic = "force-dynamic";

/** « Signaler un problème » (module 13 R26) : tout utilisateur connecté, dans son organisation active. 10 envois / h. */
export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Connectez-vous pour continuer." }, { status: 401 });
  if (!(await limiteParFenetre(`retroaction:${user.id}`, 10, 3_600_000)).ok) {
    return NextResponse.json({ error: "Trop d'envois : réessayez dans une heure." }, { status: 429 });
  }
  let fd: FormData;
  try {
    fd = await req.formData();
  } catch {
    return NextResponse.json({ error: "Envoi illisible." }, { status: 400 });
  }
  const f = fd.get("capture");
  const capture = f instanceof File && f.size > 0 ? { nom: f.name, type: f.type, contenu: Buffer.from(await f.arrayBuffer()) } : null;
  try {
    const id = await creerRetroaction(await getOrgId(), user.support ? { id: user.support.reelUid, name: `${user.support.reelNom} (session support)` } : user, { message: fd.get("message"), url: fd.get("url"), capture });
    return NextResponse.json({ ok: true, id });
  } catch (e) {
    if (e instanceof RetroactionRefusee) return NextResponse.json({ error: e.message }, { status: 400 });
    const code = (e as { code?: string } | null)?.code;
    if (code === "ESPACE_PLEIN") return NextResponse.json({ error: (e as Error).message }, { status: 400 });
    throw e;
  }
}
