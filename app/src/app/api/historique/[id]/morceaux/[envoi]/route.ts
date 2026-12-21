import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { refusFonction } from "@/lib/acces/garde";
import { getOrgId } from "@/lib/organisation/contexte";
import { envoiTermine } from "@/lib/fichiers/televersement";
import { deposer } from "@/lib/historique/depot";
import { reponseErreurDepot, utilisateurDepot } from "@/lib/historique/api";

export const dynamic = "force-dynamic";

/**
 * Fin d'un gros envoi (morceaux reçus par /api/upload/morceaux) : le fichier est déposé dans le lot d'historique
 * (aucun Document créé dans les Fichiers). Corps JSON : { chemin }.
 */
export async function POST(req: Request, { params }: { params: { id: string; envoi: string } }) {
  if (!(await auth())?.user) return NextResponse.json({ ok: false, error: "Non autorisé" }, { status: 401 });
  const refus = await refusFonction("import_historique", req);
  if (refus) return refus;
  const user = await utilisateurDepot();
  if (!user) return NextResponse.json({ ok: false, error: "Non autorisé" }, { status: 401 });
  const corps = (await req.json().catch(() => null)) as { chemin?: unknown } | null;
  try {
    const envoi = await envoiTermine(params.envoi, user.id);
    try {
      const resultats = await deposer({
        orgId: await getOrgId(), importId: params.id, userId: user.id, nom: envoi.nom,
        chemin: typeof corps?.chemin === "string" ? corps.chemin : null, source: { cheminLocal: envoi.cheminLocal },
      });
      return NextResponse.json({ ok: true, resultats });
    } finally {
      await envoi.nettoyer();
    }
  } catch (e) {
    return reponseErreurDepot(e);
  }
}
