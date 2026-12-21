/**
 * L5-08 — POST /api/kiosque/pointage, corps { resourceId, nip, type: "ENTREE" | "SORTIE", idClient } : entrée ou sortie
 * EXPLICITE d'un employé de l'organisation de la tablette appairée, avec son NIP. Sans session : l'appareil (témoin
 * httpOnly) donne l'organisation ; lib/kiosque/appareil.ts fait tout dans avecOrganisation(organisation de l'appareil).
 * Corps JSON et Origin du CRM exigés (refusOrigine). Limites, réservées avant bcrypt : 5 NIP ratés / 15 min par
 * employé, 15 / 15 min et 50 / jour par appareil. Idempotent par idClient (réessai sûr).
 */
import { revalidatePath } from "next/cache";
import { lireJson } from "@/lib/pap/api";
import { journal } from "@/lib/journal";
import { pointerAuKiosque, verifierAppareil } from "@/lib/kiosque/appareil";
import { jetonDuTemoin, validerDemande } from "@/lib/kiosque/pur";
import { json, refusAppareil, refusOrigine } from "@/lib/kiosque/reponses";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const refus = refusOrigine(req);
  if (refus) return refus;
  const v = await verifierAppareil(jetonDuTemoin(req.headers.get("cookie")));
  if (!v.ok) return refusAppareil(v.raison);
  const d = validerDemande(await lireJson<unknown>(req, 2_000));
  if (!d.ok) return json({ ok: false, error: d.error }, 400);
  const r = await pointerAuKiosque(v.appareil, d.demande);
  if (r.ok && !r.deja) {
    journal.info(`[kiosque] ${r.type === "ENTREE" ? "entrée" : "sortie"} au kiosque (appareil ${v.appareil.id})`);
    revalidatePath("/pointage");
    revalidatePath("/pointage/gestion");
  }
  return json(r);
}
