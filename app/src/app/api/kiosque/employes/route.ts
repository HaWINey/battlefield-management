/**
 * L5-08 — GET /api/kiosque/employes : pour la tablette appairée (témoin httpOnly), le nom de l'appareil et les PRÉNOMS
 * des employés actifs à NIP de SON organisation. Rien d'autre (aucun client, projet, paie ni coût). Sans session.
 * Prolonge le témoin (90 jours glissants). Appareil inconnu / révoqué : 401 et témoin effacé.
 */
import { employesDuKiosque, verifierAppareil } from "@/lib/kiosque/appareil";
import { jetonDuTemoin } from "@/lib/kiosque/pur";
import { json, poserTemoin, refusAppareil } from "@/lib/kiosque/reponses";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const jeton = jetonDuTemoin(req.headers.get("cookie"));
  const v = await verifierAppareil(jeton);
  if (!v.ok) return refusAppareil(v.raison);
  const employes = await employesDuKiosque(v.appareil);
  return poserTemoin(json({ appareil: v.appareil.nom, employes }), jeton!);
}
