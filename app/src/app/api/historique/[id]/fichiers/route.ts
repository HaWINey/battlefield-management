import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { refusFonction } from "@/lib/acces/garde";
import { getOrgId } from "@/lib/organisation/contexte";
import { deposer } from "@/lib/historique/depot";
import { reponseErreurDepot, utilisateurDepot } from "@/lib/historique/api";

export const dynamic = "force-dynamic";

/**
 * Dépôt d'un fichier dans un lot d'historique (envoi d'un bloc, 8 Mo au plus ; au-delà : /api/upload/morceaux puis
 * ../morceaux/[envoi]). Formulaire : `file`, `chemin` (chemin relatif dans le dossier déposé). Un ZIP est décompressé.
 */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  if (!(await auth())?.user) return NextResponse.json({ ok: false, error: "Non autorisé" }, { status: 401 });
  const refus = await refusFonction("import_historique", req);
  if (refus) return refus;
  const user = await utilisateurDepot();
  if (!user) return NextResponse.json({ ok: false, error: "Non autorisé" }, { status: 401 });
  const fd = await req.formData().catch(() => null);
  const f = fd?.get("file");
  if (!(f instanceof File) || !f.size) return NextResponse.json({ ok: false, error: "Aucun fichier reçu." }, { status: 400 });
  const chemin = fd?.get("chemin");
  try {
    const resultats = await deposer({
      orgId: await getOrgId(), importId: params.id, userId: user.id, nom: f.name.split(/[\\/]/).pop() || f.name,
      chemin: typeof chemin === "string" ? chemin : null, source: { donnees: Buffer.from(await f.arrayBuffer()) },
    });
    return NextResponse.json({ ok: true, resultats });
  } catch (e) {
    return reponseErreurDepot(e);
  }
}
