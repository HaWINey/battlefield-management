import { refusFonction } from "@/lib/acces/garde";
import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { auth } from "@/auth";
import { nouvelleCle, stockage } from "@/lib/storage";
import { preparerPhoto } from "@/lib/portail/photos";
import { lireIdClient } from "@/lib/hors-ligne/serveur";

/** L2B-35 : une photo de pointage pèse 10 Mo au plus avant réencodage (le téléphone l'a déjà réduite). */
const TAILLE_MAX_PHOTO_POINTAGE = 10 * 1024 * 1024;

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }
  const refusAcces = await refusFonction("pointage", request); // module 13 R6
  if (refusAcces) return refusAcces;
  const formData = await request.formData().catch(() => null);
  const file = formData?.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Aucune photo reçue." }, { status: 400 });
  }
  // Lot 5 (L5-03) : clé d'idempotence facultative (file hors ligne du terrain). Même clé = même nom de fichier : un
  // renvoi (réponse perdue en route) réécrit la même photo au lieu d'en créer une 2e. Le nom porte l'employé : la clé
  // d'un autre ne touche jamais sa photo.
  const lu = lireIdClient(formData?.get("idClient"));
  if (!lu.ok) {
    return NextResponse.json({ error: lu.erreur }, { status: 400 });
  }
  if (file.size > TAILLE_MAX_PHOTO_POINTAGE) {
    return NextResponse.json({ error: "Photo trop lourde (10 Mo au plus)." }, { status: 413 });
  }
  // Type reconnu au CONTENU, image réencodée en JPEG sans métadonnées (position GPS comprise), extension imposée.
  const photo = await preparerPhoto(Buffer.from(await file.arrayBuffer()));
  if (!photo.ok) {
    return NextResponse.json({ error: photo.erreur }, { status: 415 });
  }
  const name = await nouvelleCle(lu.idClient ? `punch-${session.user.id}-${lu.idClient}.jpg` : `punch-${randomUUID()}.jpg`);
  await stockage().put(name, photo.jpeg, "image/jpeg");
  return NextResponse.json({ ok: true, name });
}
