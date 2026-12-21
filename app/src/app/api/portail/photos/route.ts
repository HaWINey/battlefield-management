import { NextResponse } from "next/server";
import { exigerPortailApi } from "@/lib/portail/garde";
import { envoisDepuis, projetAttitre } from "@/lib/portail/lecture";
import { enregistrerPhoto } from "@/lib/portail/ecriture";
import { nomPhoto, PHOTOS_PAR_JOUR, preparerPhoto, TAILLE_MAX_PHOTO } from "@/lib/portail/photos";
import { verifierLimite } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/** Minuit (heure de Québec) du jour courant, en UTC. */
function debutDuJourQuebec(maintenant = new Date()): Date {
  const jour = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit", day: "2-digit" }).format(maintenant);
  const midiUtc = new Date(`${jour}T12:00:00Z`);
  const decalage = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Toronto", hour: "numeric", hourCycle: "h23" }).format(midiUtc)) - 12;
  return new Date(new Date(`${jour}T00:00:00Z`).getTime() - decalage * 3600_000);
}

/**
 * UNE photo par requête (limite de taille du tunnel).
 *   1-2. exigerPortailApi() : connecté, SOUS_TRAITANT, compte actif ;
 *   3. projetAttitre() : le projet doit lui être attitré (sinon 404) ;
 *   puis : 15 Mo, 30 par jour, type reconnu au CONTENU, ré-encodage JPEG (lib/portail/photos.ts).
 * La photo va dans le dossier INTERNE « à valider » du projet, jamais dans le dossier attitré.
 */
export async function POST(request: Request) {
  const compte = await exigerPortailApi();
  if (compte instanceof NextResponse) return compte;
  if (!verifierLimite(`portail:photos:${compte.id}`, 40, 3600_000).ok) {
    return NextResponse.json({ error: "Trop d'envois en peu de temps. Réessayez plus tard." }, { status: 429 });
  }
  const longueur = Number(request.headers.get("content-length") ?? 0);
  if (longueur > TAILLE_MAX_PHOTO + 64 * 1024) return NextResponse.json({ error: "Photo trop lourde (15 Mo au plus)." }, { status: 413 });

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "Envoi illisible." }, { status: 400 });
  }
  const projetId = form.get("projetId");
  const fichier = form.get("fichier");
  if (typeof projetId !== "string" || !(fichier instanceof File)) return NextResponse.json({ error: "Envoi incomplet." }, { status: 400 });

  const r = await projetAttitre(compte.id, projetId);
  if (!r) return NextResponse.json({ error: "Chantier introuvable, ou il ne vous est plus attitré." }, { status: 404 });
  const deja = await envoisDepuis(compte.id, debutDuJourQuebec());
  if ((deja ?? 0) >= PHOTOS_PAR_JOUR) return NextResponse.json({ error: `Limite de ${PHOTOS_PAR_JOUR} photos par jour atteinte.` }, { status: 429 });

  const p = await preparerPhoto(Buffer.from(await fichier.arrayBuffer()));
  if (!p.ok) return NextResponse.json({ error: p.erreur }, { status: 415 });
  await enregistrerPhoto(r.compte, r.projet, { nom: nomPhoto(fichier.name), jpeg: p.jpeg, prisLe: p.prisLe });
  return NextResponse.json({ ok: true });
}
