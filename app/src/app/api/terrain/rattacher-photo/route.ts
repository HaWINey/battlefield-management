/**
 * Lot 5 (L5-03) — POST /api/terrain/rattacher-photo : joint une photo DÉJÀ téléversée par la file hors ligne
 * (/api/upload avec idClient, section Photos du projet) au rapport du jour, à une déficience ou à un imprévu.
 *
 * Corps : { photoIdClient, cible } avec cible =
 *   { type: "rapport", projectId, jour }          rapport de l'employé ce jour-là sur ce projet ;
 *   { type: "deficience" | "imprevu", idClient }  déficience / avenant créé par la file avec cette clé.
 * Réponses : 200 { ok } (aussi pour un renvoi : idempotent) ; 202 { attendre: true } = la cible n'est pas encore
 * enregistrée (elle attend dans la file du téléphone) : la file réessaiera sans compter d'échec ; 4xx = refus.
 * Garde : celle de l'action qui crée la cible (lib/projects/terrain-api.ts) ; la photo doit être de l'employé et du
 * même projet que la cible.
 */
import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { prismaOrg } from "@/lib/organisation/db";
import { versDate } from "@/lib/projects/calendrier";
import { dejaRecu, lireIdClient, MESSAGE_AUTRE } from "@/lib/hors-ligne/serveur";
import { lireCorps, refusProjet, reponseErreur, texte, utilisateurTerrain } from "@/lib/projects/terrain-api";

export const dynamic = "force-dynamic";

const ACTION_DE: Record<string, string> = {
  rapport: "terrain-projet.rapport",
  deficience: "terrain-projet.deficienceAjouter",
  imprevu: "terrain-projet.imprevu",
};

const attendre = () => NextResponse.json({ ok: false, attendre: true }, { status: 202 });

export async function POST(req: Request) {
  const c = await lireCorps(req);
  const cible = c && c.cible && typeof c.cible === "object" ? (c.cible as Record<string, unknown>) : null;
  const type = texte(cible?.type);
  const nomAction = ACTION_DE[type];
  // Garde AVANT tout refus de forme : sans session, la file attend la reconnexion (401).
  const user = await utilisateurTerrain(req, nomAction ?? "terrain-projet.rapport");
  if (user instanceof Response) return user;
  if (!c || !cible || !nomAction) return reponseErreur("Corps attendu : { photoIdClient, cible: { type: rapport | deficience | imprevu, … } }.");
  const lu = lireIdClient(c.photoIdClient);
  if (!lu.ok) return reponseErreur(lu.erreur);
  if (!lu.idClient) return reponseErreur("photoIdClient manquant.");

  const { db } = await prismaOrg();
  const d = await dejaRecu(db, "document", lu.idClient, user.id);
  if (d.etat === "autre") return reponseErreur(MESSAGE_AUTRE, 409);
  if (d.etat === "nouveau") return reponseErreur("Photo pas encore reçue : réessayez l'envoi.", 409);
  const photo = await db.document.findUnique({ where: { id: d.id }, select: { id: true, projectId: true } });
  if (!photo) return reponseErreur("Photo introuvable.", 409);

  let projectId: string;
  if (type === "rapport") {
    projectId = texte(cible.projectId);
    const refus = await refusProjet(user, projectId);
    if (refus) return refus;
    const jour = texte(cible.jour);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(jour)) return reponseErreur("Jour du rapport invalide.");
    if (photo.projectId !== projectId) return reponseErreur("Cette photo n'est pas sur ce projet.", 409);
    const log = await db.dailyLog.findFirst({ where: { projectId, authorId: user.id, date: versDate(jour) }, orderBy: { createdAt: "desc" }, select: { id: true } });
    if (!log) return attendre();
    await db.document.update({ where: { id: photo.id }, data: { dailyLogId: log.id, categorie: "PHOTO" } });
  } else {
    const ci = lireIdClient(cible.idClient);
    if (!ci.ok || !ci.idClient) return reponseErreur("Clé de la cible invalide.");
    const trouve =
      type === "deficience"
        ? await db.punchListItem.findFirst({ where: { idClient: ci.idClient }, select: { id: true, projectId: true, creeParId: true, photoDocumentId: true } })
        : await db.changeOrder.findFirst({ where: { idClient: ci.idClient }, select: { id: true, projectId: true, creeParId: true, photoDocumentId: true, signedAt: true } });
    if (!trouve) return attendre();
    if (trouve.creeParId !== user.id) return reponseErreur(MESSAGE_AUTRE, 409);
    projectId = trouve.projectId;
    const refus = await refusProjet(user, projectId);
    if (refus) return refus;
    if (photo.projectId !== projectId) return reponseErreur("Cette photo n'est pas sur ce projet.", 409);
    await db.document.update({ where: { id: photo.id }, data: { categorie: "PHOTO" } });
    // Une seule photo par déficience / imprévu : la première arrivée reste (les autres restent dans les photos du projet).
    // Un avenant signé par le client ne change plus.
    const signe = "signedAt" in trouve && !!trouve.signedAt;
    if (!trouve.photoDocumentId && !signe) {
      if (type === "deficience") await db.punchListItem.updateMany({ where: { id: trouve.id, photoDocumentId: null }, data: { photoDocumentId: photo.id } });
      else await db.changeOrder.updateMany({ where: { id: trouve.id, photoDocumentId: null, signedAt: null }, data: { photoDocumentId: photo.id } });
    }
  }
  revalidatePath(`/projets/${projectId}`);
  revalidatePath(`/m/rapport/${projectId}`);
  revalidatePath(`/m/deficiences/${projectId}`);
  return NextResponse.json({ ok: true });
}
