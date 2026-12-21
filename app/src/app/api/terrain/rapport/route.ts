/**
 * Lot 5 (L5-03) — POST /api/terrain/rapport : rapport de fin de journée envoyé par la FILE HORS LIGNE du téléphone
 * (route stable : un rapport gardé avant un déploiement part encore après). Double l'action `terrain-projet.rapport`
 * (même garde : lib/projects/terrain-api.ts ; même fonction : `enregistrerRapport`).
 *
 * Corps : { idClient, projectId, jour (AAAA-MM-JJ), fait, bloque?, heures?, meteo? }.
 * Idempotent : un rapport par projet, auteur et jour (rouvrir = modifier) ; un RENVOI identique (réponse perdue en
 * route) ne republie pas le résumé dans le canal du chantier et ne réalerte pas le bureau.
 * Les photos suivent à part (genre « photo », /api/upload puis /api/terrain/rattacher-photo).
 */
import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { prismaOrg } from "@/lib/organisation/db";
import { enregistrerRapport } from "@/lib/projects/terrain";
import { jourQuebec, versDate } from "@/lib/projects/calendrier";
import { lireCorps, nombreOuNull, refusProjet, reponseErreur, texte, texteOuNull, utilisateurTerrain } from "@/lib/projects/terrain-api";

export const dynamic = "force-dynamic";

const propre = (t: string | null | undefined) => (t ?? "").replace(/\s+\n/g, "\n").trim();

export async function POST(req: Request) {
  const user = await utilisateurTerrain(req, "terrain-projet.rapport");
  if (user instanceof Response) return user;
  const c = await lireCorps(req);
  if (!c) return reponseErreur("Corps JSON attendu.");
  const projectId = texte(c.projectId);
  const refus = await refusProjet(user, projectId);
  if (refus) return refus;

  const jour = /^\d{4}-\d{2}-\d{2}$/.test(texte(c.jour)) ? texte(c.jour) : jourQuebec(new Date());
  const champs = { fait: texte(c.fait), bloque: texteOuNull(c.bloque), heures: nombreOuNull(c.heures), meteo: texteOuNull(c.meteo), jour };

  // Renvoi identique (le premier envoi est arrivé, sa réponse s'est perdue) : rien à refaire.
  const { db } = await prismaOrg();
  const existant = await db.dailyLog.findFirst({
    where: { projectId, authorId: user.id, date: versDate(jour) },
    orderBy: { createdAt: "desc" },
    select: { id: true, travauxRealises: true, blocage: true, meteo: true, heures: true },
  });
  const heures = champs.heures == null ? null : Math.round(champs.heures * 100) / 100;
  if (
    existant &&
    propre(existant.travauxRealises) === propre(champs.fait) &&
    (propre(existant.blocage) || null) === (propre(champs.bloque) || null) &&
    (propre(existant.meteo) || null) === (propre(champs.meteo) || null) &&
    (existant.heures == null ? null : Number(existant.heures)) === heures
  ) {
    return NextResponse.json({ ok: true, id: existant.id, deja: true });
  }

  const r = await enregistrerRapport(user, projectId, champs);
  if (!r.ok) return reponseErreur(r.error);
  revalidatePath(`/projets/${projectId}`);
  revalidatePath(`/m/rapport/${projectId}`);
  return NextResponse.json(r);
}
