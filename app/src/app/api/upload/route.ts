import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prismaOrg } from "@/lib/organisation/db";
import { nouvelleCle, stockage } from "@/lib/storage";
import { creerDocumentTeleverse, ErreurEnvoi, lienIntrouvable, lireLiens, nomInterne } from "@/lib/fichiers/televersement";
import { estEspacePlein } from "@/lib/acces/erreurs";
import type { Role } from "@prisma/client";
import { envoiFichierPermis, roleRestreintAuxProjets } from "@/lib/securite/acces-projet";
import { nomSeul } from "@/lib/fichiers/arborescence";
import { refusSiSignee } from "@/lib/soumissions/gel";
import { dejaRecu, lireIdClient, MESSAGE_AUTRE } from "@/lib/hors-ligne/serveur";

/**
 * Envoi d'un coup (fichiers < ~25 Mo). Les gros passent par /api/upload/morceaux.
 * Champ facultatif « idClient » (lot 5, L5-02 : file hors ligne du terrain) : un renvoi de la même clé rend le
 * Document déjà créé (`deja: true`) sans réécrire le fichier ; la clé d'un autre employé est refusée (409).
 */
export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }

  const formData = await request.formData();
  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Aucun fichier" }, { status: 400 });
  }

  // Liens (client, projet, tâche, journal, dossier, prospect) et section forcée (Photos, Soumissions…).
  const liens = lireLiens((cle) => formData.get(cle));
  const quoteId = (formData.get("quoteId") as string) || null;
  const qui = { id: session.user.id, role: session.user.role as Role };
  if (!(await envoiFichierPermis(qui, liens)) || (quoteId && roleRestreintAuxProjets(qui))) {
    return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
  }

  // Audit 2e organisation (C4) : chaque lien (et la soumission) doit exister dans l'organisation active, AVANT
  // d'écrire le fichier ou le Document. Autre organisation ou id inconnu = 404 (rien d'écrit, aucun Document orphelin).
  const { db, orgId } = await prismaOrg();
  const manque = await lienIntrouvable(db, liens, quoteId);
  if (manque) return NextResponse.json({ error: manque }, { status: 404 });

  const lu = lireIdClient(formData.get("idClient"));
  if (!lu.ok) return NextResponse.json({ error: lu.erreur }, { status: 400 });
  if (lu.idClient) {
    const d = await dejaRecu(db, "document", lu.idClient, session.user.id);
    if (d.etat === "autre") return NextResponse.json({ error: MESSAGE_AUTRE }, { status: 409 });
    if (d.etat === "deja") {
      const existant = await db.document.findUnique({ where: { id: d.id }, select: { cheminFichier: true } });
      return NextResponse.json({ ok: true, id: d.id, storedName: existant?.cheminFichier ?? null, deja: true });
    }
  }

  // Lot 1 (L1-03) : le PDF d'une soumission signée ne se remplace plus (vérifié AVANT d'écrire quoi que ce soit).
  if (quoteId) {
    const gel = await refusSiSignee(quoteId);
    if (gel) return NextResponse.json({ error: gel }, { status: 409 });
  }

  // Jamais de chemin dans le nom (« Dossier/sous/a.jpg » envoyé par certains navigateurs).
  const nom = nomSeul(file.name);
  const storedName = await nouvelleCle(nomInterne(nom), orgId);
  const bytes = Buffer.from(await file.arrayBuffer());
  try {
    await stockage(orgId).put(storedName, bytes, file.type || null);
  } catch (e) {
    // Quota du forfait (module 13 R9) : refus clair au lieu d'une erreur 500.
    if (estEspacePlein(e)) return NextResponse.json({ error: (e as Error).message }, { status: 413 });
    throw e;
  }

  let doc: Awaited<ReturnType<typeof creerDocumentTeleverse>>;
  try {
    doc = await creerDocumentTeleverse({
      storedName,
      nom,
      type: file.type || null,
      taille: bytes.length,
      liens,
      userId: session.user.id,
      source: bytes,
      idClient: lu.idClient,
      orgId,
    });
  } catch (e) {
    if (e instanceof ErreurEnvoi) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }

  // If uploading for a quote, store the PDF path on the Quote record
  if (quoteId) {
    await db.quote.update({
      where: { id: quoteId },
      data: { pdfCustomPath: storedName },
    });
  }

  return NextResponse.json({ ok: true, id: doc.id, storedName: doc.cheminFichier });
}
