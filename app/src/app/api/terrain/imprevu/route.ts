/**
 * Lot 5 (L5-03) — POST /api/terrain/imprevu : imprévu signalé par la FILE HORS LIGNE du téléphone (route stable).
 * Double l'action `terrain-projet.imprevu` (même garde : lib/projects/terrain-api.ts ; même fonction :
 * `signalerImprevu`, même audit). Montant : rôles des finances seulement (ignoré sinon).
 *
 * Corps : { idClient, projectId, description, impactJours?, montant? }. IDEMPOTENT par idClient (ChangeOrder.idClient) :
 * un renvoi rend l'avenant déjà créé, sans 2e avenant, 2e tâche ni 2e message au canal. La photo suit à part.
 */
import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { prismaOrg } from "@/lib/organisation/db";
import { canEditFinance } from "@/lib/session";
import { recordAudit } from "@/lib/audit";
import { signalerImprevu } from "@/lib/projects/terrain";
import { dejaRecu, estConflitIdClient, lireIdClient, MESSAGE_AUTRE } from "@/lib/hors-ligne/serveur";
import { lireCorps, nombreOuNull, refusProjet, reponseErreur, texte, utilisateurTerrain } from "@/lib/projects/terrain-api";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const user = await utilisateurTerrain(req, "terrain-projet.imprevu");
  if (user instanceof Response) return user;
  const c = await lireCorps(req);
  if (!c) return reponseErreur("Corps JSON attendu.");
  const lu = lireIdClient(c.idClient);
  if (!lu.ok) return reponseErreur(lu.erreur);
  if (!lu.idClient) return reponseErreur("idClient manquant.");
  const idClient = lu.idClient;
  const projectId = texte(c.projectId);
  const refus = await refusProjet(user, projectId);
  if (refus) return refus;

  const { db } = await prismaOrg();
  const deja = async () => {
    const d = await dejaRecu(db, "changeOrder", idClient, user.id);
    if (d.etat === "autre") return reponseErreur(MESSAGE_AUTRE, 409);
    if (d.etat === "deja") return NextResponse.json({ ok: true, id: d.id, deja: true });
    return null;
  };
  const avant = await deja();
  if (avant) return avant;

  let r: Awaited<ReturnType<typeof signalerImprevu>>;
  try {
    r = await signalerImprevu(
      user,
      projectId,
      { description: texte(c.description), impactJours: nombreOuNull(c.impactJours), montant: nombreOuNull(c.montant), idClient },
      { peutChiffrer: canEditFinance(user.role) },
    );
  } catch (e) {
    // Même clé envoyée deux fois en même temps (deux onglets) : l'autre envoi l'a enregistrée.
    if (estConflitIdClient(e)) return (await deja()) ?? reponseErreur("Envoi en double : réessayez.", 503);
    throw e;
  }
  if (!r.ok) return reponseErreur(r.error);
  await recordAudit({ entityType: "PROJECT", entityId: projectId, action: "UPDATE", user, summary: `Imprévu signalé : avenant ${r.numero} (brouillon)` });
  revalidatePath(`/projets/${projectId}`);
  revalidatePath(`/m/rapport/${projectId}`);
  revalidatePath(`/m/deficiences/${projectId}`);
  revalidatePath("/taches");
  return NextResponse.json(r);
}
