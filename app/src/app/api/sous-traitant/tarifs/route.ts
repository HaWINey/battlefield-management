import { NextResponse } from "next/server";
import { organisationDisponible, reponseIndisponible } from "@/lib/organisation/statut";
import { prismaDeLigne } from "@/lib/organisation/ligne";
import { avecOrganisation } from "@/lib/organisation/contexte";
import type { PrismaClient } from "@prisma/client";
import { journal } from "@/lib/journal";
import { verifierSousTraitant } from "@/lib/sous-traitants/liens-prix";
import { articlesPour } from "@/lib/sous-traitants/articles-prix";
import { ajouterAuReferencement, annulerDemandePrix, garderPiece, journaliserSt, pieceAcceptee, type PieceJointeGardee } from "@/lib/sous-traitants/demande-prix";
import { enregistrerPrix, planifierReponseSt } from "@/lib/sous-traitants/agent-prix";

export const dynamic = "force-dynamic";

const GAMMES = new Set(["ECONOMIQUE", "MILIEU", "HAUT_DE_GAMME"]);
const LIBELLE_GAMME: Record<string, string> = { ECONOMIQUE: "économique", MILIEU: "milieu de gamme", HAUT_DE_GAMME: "haut de gamme" };

/** « 6,50 $ » → 6.5 ; vide / illisible → null. */
function montant(v: FormDataEntryValue | null): number | null {
  const s = String(v ?? "").replace(/\s/g, "").replace(",", ".").replace(/[^\d.]/g, "");
  const n = Number(s);
  return s && Number.isFinite(n) && n > 0 && n < 1_000_000 ? Math.round(n * 100) / 100 : null;
}
const texte = (v: FormDataEntryValue | null, max: number) => String(v ?? "").trim().slice(0, max);

/** Formulaire public « Vos tarifs » (lien signé). Multipart : la limite des Server Actions (1 Mo) bloquerait les PDF. */
export async function POST(req: Request) {
  let fd: FormData;
  try {
    fd = await req.formData();
  } catch {
    return NextResponse.json({ ok: false, error: "Envoi illisible." }, { status: 400 });
  }
  const id = texte(fd.get("id"), 40);
  const sig = texte(fd.get("sig"), 40);
  if (!verifierSousTraitant(id, sig)) return NextResponse.json({ ok: false, error: "Lien invalide." }, { status: 403 });
  // Sans session : l'organisation est celle de la fiche du lien signé (étape 7, lot 4).
  // Fiche inconnue (effacée) : « lien invalide » sans repli sur une organisation par défaut.
  const ligne = await prismaDeLigne("SousTraitant", "id", id);
  if (!ligne) return NextResponse.json({ ok: false, error: "Lien invalide." }, { status: 404 });
  const { db, orgId } = ligne;
  if (!(await organisationDisponible(orgId))) return reponseIndisponible(true); // module 13 R15/R17
  // Audit 2e organisation (C2) : tout le traitement tourne dans la compagnie de la fiche (journal, job de l'IA, pièces
  // jointes, fiche Référencement), jamais dans l'organisation implicite (l'opératrice, sans session).
  return avecOrganisation(orgId, () => traiter(fd, id, db, orgId));
}

async function traiter(fd: FormData, id: string, db: PrismaClient, orgId: string): Promise<Response> {
  const st = await db.sousTraitant.findUnique({ where: { id } });
  if (!st) return NextResponse.json({ ok: false, error: "Lien invalide." }, { status: 404 });

  const lignes = articlesPour(st.specialite)
    .map((a) => ({ cle: a.cle, libelle: a.libelle, unite: a.unite, prix: montant(fd.get(`prix_${a.cle}`)), prixMin: null, prixMax: null, note: texte(fd.get(`note_${a.cle}`), 300) || null, source: "formulaire" }))
    .filter((l) => l.prix !== null || l.note);
  const gamme = GAMMES.has(texte(fd.get("gamme"), 20)) ? texte(fd.get("gamme"), 20) : null;
  const description = texte(fd.get("description"), 500) || null;
  const delai = texte(fd.get("delai"), 200);
  const zone = texte(fd.get("zone"), 200);
  const commentaire = texte(fd.get("commentaire"), 2000);
  const referencement = fd.get("referencement") === "oui";

  const pieces: PieceJointeGardee[] = [];
  for (const f of fd.getAll("fichiers").slice(0, 5)) {
    if (!(f instanceof File) || !f.size) continue;
    if (!pieceAcceptee(f.name, f.type, f.size)) return NextResponse.json({ ok: false, error: `Fichier refusé : ${f.name} (PDF, image ou Excel, 15 Mo au plus).` }, { status: 400 });
    pieces.push(await garderPiece(st.id, f.name, f.type || "application/octet-stream", Buffer.from(await f.arrayBuffer())));
  }
  if (!lignes.length && !pieces.length && !gamme && !description && !commentaire && !referencement) {
    return NextResponse.json({ ok: false, error: "Remplissez au moins un prix ou joignez votre liste de prix." }, { status: 400 });
  }

  const resume = [
    ...lignes.map((l) => `- ${l.libelle} : ${l.prix !== null ? `${l.prix} $ / ${l.unite}` : "—"}${l.note ? ` (${l.note})` : ""}`),
    gamme ? `Service : ${LIBELLE_GAMME[gamme]}` : "",
    description ? `Description : ${description}` : "",
    delai ? `Délai : ${delai}` : "",
    zone ? `Secteurs : ${zone}` : "",
    commentaire ? `Commentaire : ${commentaire}` : "",
    referencement ? "Veut rejoindre le programme de référencement." : "",
  ].filter(Boolean).join("\n");

  const message = await db.sousTraitantMessage.create({
    data: { organizationId: orgId, sousTraitantId: st.id, sens: "FORMULAIRE", sujet: "Formulaire « Vos tarifs »", corps: resume || "(fichiers seulement)", piecesJointes: pieces.length ? (pieces as never) : undefined },
  });
  const n = await enregistrerPrix(st.id, lignes, "FORMULAIRE", message.id);
  await db.sousTraitant.update({
    where: { id: st.id },
    data: {
      formulairePrixAt: new Date(),
      ...(gamme ? { gamme } : {}),
      ...(description ? { descriptionService: description } : {}),
      notes: [st.notes, delai ? `Délai habituel : ${delai}` : null, zone ? `Secteurs : ${zone}` : null].filter(Boolean).join("\n") || null,
    },
  });
  const annules = await annulerDemandePrix(st.id);
  await journaliserSt(st.id, `Formulaire « Vos tarifs » rempli : ${n} prix à valider${pieces.length ? `, ${pieces.length} fichier(s)` : ""}${annules ? ` — ${annules} relance(s) arrêtée(s)` : ""}`);
  if (referencement) await ajouterAuReferencement(st.id, "formulaire Vos tarifs").catch((e) => journal.error("[tarifs] référencement:", (e as Error).message));
  if (pieces.length) await planifierReponseSt(st.id, "formulaire");
  return NextResponse.json({ ok: true });
}
