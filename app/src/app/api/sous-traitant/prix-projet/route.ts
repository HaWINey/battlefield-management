import { NextResponse } from "next/server";
import { journal } from "@/lib/journal";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { reponseIndisponible } from "@/lib/organisation/statut";
import { garderPiece, pieceAcceptee, type PieceJointeGardee } from "@/lib/sous-traitants/demande-prix";
import { ErreurPrixProjet, repondrePrixProjet, verifierReponseProjet } from "@/lib/sous-traitants/prix-projet";
import { lireMontant } from "@/lib/sous-traitants/travaux-specialites";
import { prismaOrg } from "@/lib/organisation/db";

export const dynamic = "force-dynamic";

const texte = (v: FormDataEntryValue | null, max: number) => String(v ?? "").trim().slice(0, max) || null;

/** Formulaire public « votre prix pour ce projet » (lien signé de la réponse). Multipart : pièces jointes PDF. */
async function traiter(id: string, sig: string, fd: FormData) {
  if (!verifierReponseProjet(id, sig)) return NextResponse.json({ ok: false, error: "Lien invalide." }, { status: 403 });
  const { db } = await prismaOrg();
  const r = await db.reponsePrixProjet.findUnique({ where: { id }, select: { sousTraitantId: true } });
  if (!r) return NextResponse.json({ ok: false, error: "Lien invalide." }, { status: 404 });
  const disponible = fd.get("disponible") !== "non";
  const brut = texte(fd.get("montant"), 40);
  const montant = brut ? lireMontant(brut) : null;
  if (disponible && brut && montant === null) return NextResponse.json({ ok: false, error: "Montant illisible : inscrivez seulement le chiffre (ex. 2 400)." }, { status: 400 });
  const pieces: PieceJointeGardee[] = [];
  for (const f of fd.getAll("fichiers").slice(0, 3)) {
    if (!(f instanceof File) || !f.size) continue;
    if (!pieceAcceptee(f.name, f.type, f.size)) return NextResponse.json({ ok: false, error: `Fichier refusé : ${f.name} (PDF, image ou Excel, 15 Mo au plus).` }, { status: 400 });
    pieces.push(await garderPiece(r.sousTraitantId, f.name, f.type || "application/octet-stream", Buffer.from(await f.arrayBuffer())));
  }
  try {
    await repondrePrixProjet(id, { disponible, montant, delai: texte(fd.get("delai"), 200), conditions: texte(fd.get("conditions"), 1500), note: texte(fd.get("note"), 1500), pieces });
  } catch (e) {
    if (e instanceof ErreurPrixProjet) return NextResponse.json({ ok: false, error: e.message }, { status: 409 });
    journal.error("[prix-projet] formulaire :", (e as Error).message);
    return NextResponse.json({ ok: false, error: "Un pépin est survenu. Réessayez ou répondez simplement au courriel." }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}

export async function POST(req: Request) {
  let fd: FormData;
  try {
    fd = await req.formData();
  } catch {
    return NextResponse.json({ ok: false, error: "Envoi illisible." }, { status: 400 });
  }
  const id = String(fd.get("id") ?? "").slice(0, 40);
  const sig = String(fd.get("sig") ?? "").slice(0, 40);
  if (!verifierReponseProjet(id, sig)) return NextResponse.json({ ok: false, error: "Lien invalide." }, { status: 403 });
  // Sans session : l'organisation est celle de la réponse du lien signé.
  return dansOrgDeLigne("ReponsePrixProjet", "id", id, () => traiter(id, sig, fd), () => reponseIndisponible(true));
}
