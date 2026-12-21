/**
 * Lot 5 (L5-03) — POST /api/terrain/deficience : déficience (retouche) ajoutée par la FILE HORS LIGNE du téléphone
 * (route stable). Double l'action `terrain-projet.deficienceAjouter` (même garde : lib/projects/terrain-api.ts ;
 * même fonction : `ajouterDeficience`).
 *
 * Corps : { idClient, projectId, description, note?, assignedToId? }. IDEMPOTENT par idClient (PunchListItem.idClient) :
 * un renvoi rend la déficience déjà créée, jamais une 2e. La photo suit à part (/api/terrain/rattacher-photo).
 */
import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { prismaOrg } from "@/lib/organisation/db";
import { ajouterDeficience } from "@/lib/projects/terrain";
import { dejaRecu, estConflitIdClient, lireIdClient, MESSAGE_AUTRE } from "@/lib/hors-ligne/serveur";
import { lireCorps, refusProjet, reponseErreur, texte, texteOuNull, utilisateurTerrain } from "@/lib/projects/terrain-api";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const user = await utilisateurTerrain(req, "terrain-projet.deficienceAjouter");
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
    const d = await dejaRecu(db, "punchListItem", idClient, user.id);
    if (d.etat === "autre") return reponseErreur(MESSAGE_AUTRE, 409);
    if (d.etat === "deja") return NextResponse.json({ ok: true, id: d.id, deja: true });
    return null;
  };
  const avant = await deja();
  if (avant) return avant;

  let r: Awaited<ReturnType<typeof ajouterDeficience>>;
  try {
    r = await ajouterDeficience(user, projectId, { description: texte(c.description), note: texteOuNull(c.note), assignedToId: texteOuNull(c.assignedToId), idClient });
  } catch (e) {
    if (estConflitIdClient(e)) return (await deja()) ?? reponseErreur("Envoi en double : réessayez.", 503);
    throw e;
  }
  if (!r.ok) return reponseErreur(r.error);
  revalidatePath(`/projets/${projectId}`);
  revalidatePath(`/m/rapport/${projectId}`);
  revalidatePath(`/m/deficiences/${projectId}`);
  return NextResponse.json(r);
}
