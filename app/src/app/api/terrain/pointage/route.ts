/**
 * Lot 5 (L5-04) — POST /api/terrain/pointage, corps { gestes: GestePointage[] } (1 à 20) → { resultats: ResultatGeste[] }.
 * Route STABLE appelée par la file hors ligne du téléphone (components/hors-ligne/executeurs.ts) : jamais une action
 * serveur (son identifiant change à chaque build ; un pointage gardé avant un déploiement échouerait après).
 * Session obligatoire (401 = la file attend la reconnexion) ; l'employé est celui de la session, jamais un id du corps.
 * Idempotent par idClient. Règles : lib/timeclock/gestes.ts ; écriture : ./enregistrer.ts.
 */
import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { refusFonction } from "@/lib/acces/garde";
import { currentUser } from "@/lib/session";
import { getOrgId } from "@/lib/organisation/contexte";
import { actionConnectePermise } from "@/lib/securite/permissions";
import { lireJson } from "@/lib/pap/api";
import { journal } from "@/lib/journal";
import { MAX_LOT_GESTES } from "@/lib/timeclock/gestes";
import { employeDuCompte, enregistrerGestes } from "./enregistrer";

export const dynamic = "force-dynamic";

const erreur = (message: string, status: number) => NextResponse.json({ error: message }, { status });

export async function POST(req: Request) {
  const user = await currentUser();
  if (!user) return erreur("Non autorisé", 401);
  if (user.plateforme || !actionConnectePermise(user.role, "timeclock.clockIn")) return erreur("Accès refusé.", 403);
  let orgId: string;
  try {
    orgId = await getOrgId();
  } catch {
    return erreur("Accès refusé.", 403);
  }
  const refus = await refusFonction("pointage", req, orgId); // module 13 R6
  if (refus) return refus;

  const corps = await lireJson<{ gestes?: unknown }>(req, 200_000);
  if (!corps || !Array.isArray(corps.gestes) || corps.gestes.length === 0) return erreur("Corps attendu : { gestes: [...] }.", 400);
  if (corps.gestes.length > MAX_LOT_GESTES) return erreur(`Au plus ${MAX_LOT_GESTES} pointages par envoi.`, 413);

  const emp = await employeDuCompte(orgId, user);
  if (!emp) return erreur("Aucune fiche d'employé liée à ce compte : voyez le bureau.", 403);

  const resultats = await enregistrerGestes(orgId, emp.id, corps.gestes);
  const aConfirmer = resultats.filter((r) => r.ok && r.aConfirmer).length;
  if (aConfirmer) journal.warn(`[pointage] ${aConfirmer} pointage(s) hors ligne à confirmer (employé ${emp.id})`);
  if (resultats.some((r) => r.ok && !r.deja)) {
    revalidatePath("/pointage");
    revalidatePath("/pointage/gestion");
  }
  return NextResponse.json({ resultats });
}
