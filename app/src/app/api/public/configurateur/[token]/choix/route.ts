import { NextResponse } from "next/server";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { reponseIndisponible } from "@/lib/organisation/statut";
import { journal } from "@/lib/journal";
import { ipPourLimite, limiteParFenetre } from "@/lib/securite/limite-base";
import { recevoirChoix } from "@/lib/configurateur-3d/serveur/flux";
import { ErreurConfigurateur, MAX_CAPTURE } from "@/lib/configurateur-3d/serveur/service";
import { MAX_IMAGE_GALERIE, MAX_IMAGES_GALERIE, MAX_NOTES_CLIENT, MAX_TEXTE_NOTE_CLIENT } from "@/lib/configurateur-3d/notes-client";

export const dynamic = "force-dynamic";

/**
 * « Envoyer mes choix » de la page client : variantes, finis, message facultatif et capture PNG (5 Mo au plus),
 * notes posées dans la 3D (`notes`, JSON : 20 au plus, 500 caractères chacune) et images de sa galerie
 * (`galerie0`…`galerie5`, JPEG/PNG de 1,5 Mo au plus). Rien de tout ça n'est envoyé avant le clic « Envoyer ».
 * Jeton = accès. Limites : 10 envois par lien et par heure (en base), 20 par adresse IP et par heure.
 */
async function _POST(request: Request, { params }: { params: { token: string } }) {
  const ip = ipPourLimite(request);
  const lim = await limiteParFenetre(`configurateur:ip:${ip}`, 20, 3_600_000);
  if (!lim.ok) return NextResponse.json({ erreur: "Trop d'envois en peu de temps : réessayez plus tard." }, { status: 429 });
  const longueur = Number(request.headers.get("content-length") ?? 0);
  if (longueur > 3 * MAX_CAPTURE + MAX_IMAGES_GALERIE * MAX_IMAGE_GALERIE + 200_000) return NextResponse.json({ erreur: "Envoi trop volumineux." }, { status: 413 });
  let fd: FormData;
  try {
    fd = await request.formData();
  } catch {
    return NextResponse.json({ erreur: "Envoi illisible." }, { status: 400 });
  }
  const lireImage = async (cle: string, max = MAX_CAPTURE): Promise<Buffer | null | "trop"> => {
    const f = fd.get(cle);
    if (!f || typeof f !== "object" || !("arrayBuffer" in f)) return null;
    if ((f as Blob).size > max) return "trop";
    return Buffer.from(await (f as Blob).arrayBuffer());
  };
  let choix: unknown;
  let options: { libelle?: string; choix: unknown; image?: Buffer | null }[] | undefined;
  try {
    choix = JSON.parse(String(fd.get("choix") ?? "{}"));
    // plusieurs combinaisons (« Option A, B, C ») : options = [{ libelle, choix }], images image0, image1, image2
    const brut = fd.get("options");
    if (typeof brut === "string" && brut) {
      const liste = JSON.parse(brut) as { libelle?: unknown; choix?: unknown }[];
      if (!Array.isArray(liste) || liste.length < 1 || liste.length > 3) throw new Error("options");
      options = [];
      for (const [i, o] of liste.entries()) {
        const image = await lireImage(`image${i}`);
        if (image === "trop") return NextResponse.json({ erreur: "Image trop lourde (5 Mo au plus)." }, { status: 413 });
        options.push({ libelle: typeof o.libelle === "string" ? o.libelle : undefined, choix: o.choix, image });
      }
    }
  } catch {
    return NextResponse.json({ erreur: "Choix illisibles." }, { status: 400 });
  }
  const png = options ? null : await lireImage("image");
  if (png === "trop") return NextResponse.json({ erreur: "Image trop lourde (5 Mo au plus)." }, { status: 413 });
  // notes du client (vérifiées en détail par recevoirChoix) : texte borné avant même de lire le JSON
  let notes: unknown;
  const notesBrut = fd.get("notes");
  if (typeof notesBrut === "string" && notesBrut) {
    if (notesBrut.length > MAX_NOTES_CLIENT * (MAX_TEXTE_NOTE_CLIENT * 2 + 300)) return NextResponse.json({ erreur: "Notes trop longues." }, { status: 413 });
    try { notes = JSON.parse(notesBrut); } catch { return NextResponse.json({ erreur: "Notes illisibles." }, { status: 400 }); }
  }
  // galerie « Mes images » : galerie0 … galerie5 ; une 7e image = refus
  if (fd.get(`galerie${MAX_IMAGES_GALERIE}`)) return NextResponse.json({ erreur: `${MAX_IMAGES_GALERIE} images au plus.` }, { status: 413 });
  const galerie: Buffer[] = [];
  for (let i = 0; i < MAX_IMAGES_GALERIE; i++) {
    const b = await lireImage(`galerie${i}`, MAX_IMAGE_GALERIE);
    if (b === "trop") return NextResponse.json({ erreur: "Image trop lourde (1,5 Mo au plus)." }, { status: 413 });
    if (b) galerie.push(b);
  }
  try {
    await recevoirChoix(params.token, { choix, options, message: String(fd.get("message") ?? ""), image: png, appareil: String(fd.get("appareil") ?? "") || null, notes, galerie });
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof ErreurConfigurateur) return NextResponse.json({ erreur: e.message }, { status: 400 });
    journal.error("[configurateur] réception des choix :", e);
    return NextResponse.json({ erreur: "Envoi impossible pour le moment. Réessayez dans un instant." }, { status: 500 });
  }
}

export async function POST(a0: Parameters<typeof _POST>[0], a1: Parameters<typeof _POST>[1]) {
  return dansOrgDeLigne("ConfigurateurPartage", "token", a1.params.token, () => _POST(a0, a1), () => reponseIndisponible(true));
}
