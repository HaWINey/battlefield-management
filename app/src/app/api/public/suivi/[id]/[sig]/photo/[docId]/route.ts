import { NextResponse } from "next/server";
import { cleTeleversement } from "@/lib/storage";
import { miniature, servirFichier } from "@/lib/file-serve";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { reponseIndisponible } from "@/lib/organisation/statut";
import { verifyProjectToken } from "@/lib/public-link";
import { photoSuiviPublique } from "@/lib/projects/suivi-client";

export const dynamic = "force-dynamic";

const introuvable = () => NextResponse.json({ error: "Introuvable" }, { status: 404, headers: { "Cache-Control": "no-store" } });

/**
 * Photo d'avancement de la page publique /suivi (lot 7.1) : jeton du PROJET, document rattaché à CE projet, image, cochée
 * « visible au client » (lib/projects/suivi-client.ts → photoSuiviPublique). Toujours une version RÉDUITE et réencodée
 * (webp 480 ou 1600 px, sans EXIF ni GPS) au nom neutre ; jamais l'original. `no-store` : une photo décochée disparaît
 * tout de suite. Toute cause de refus (jeton, autre projet, non visible, inconnue) = le même 404.
 */
async function _GET(request: Request, { params }: { params: { id: string; sig: string; docId: string } }) {
  const doc = await photoSuiviPublique(params.id, params.sig, params.docId);
  if (!doc) return introuvable();
  const largeur = new URL(request.url).searchParams.get("w") === "480" ? 480 : 1600;
  const cle = await miniature(cleTeleversement(doc.cheminFichier), doc.id, largeur);
  const r = await servirFichier(cle, { type: "image/webp", filename: "photo.webp" });
  r.headers.set("Cache-Control", "no-store");
  r.headers.set("X-Robots-Tag", "noindex, nofollow");
  r.headers.set("Referrer-Policy", "no-referrer");
  return r;
}

export async function GET(a0: Parameters<typeof _GET>[0], a1: Parameters<typeof _GET>[1]) {
  if (!verifyProjectToken(a1.params.id, a1.params.sig)) return introuvable();
  return dansOrgDeLigne("Project", "id", a1.params.id, () => _GET(a0, a1), () => reponseIndisponible());
}
