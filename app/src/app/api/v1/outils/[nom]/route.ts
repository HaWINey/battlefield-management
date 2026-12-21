import { traiterApi } from "@/lib/api-publique/rest";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Appel d'un outil : corps JSON = ses arguments ; réponse = son résultat (202 + enAttente si approbation requise). */
export function POST(req: Request, { params }: { params: { nom: string } }) {
  return traiterApi(req, { type: "appel", nom: params.nom });
}
