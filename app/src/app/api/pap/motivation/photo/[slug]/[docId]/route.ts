/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T7.3) — GET /api/pap/motivation/photo/<slug>/<docId>?w= : image PUBLIQUE de la
 * carte d'affaires QR (photo du vendeur actif, ou photo d'un chantier de terrassement dont le client a coché
 * « photos de référence »). Toujours une MINIATURE webp (sharp retire les métadonnées EXIF, donc la position GPS) ;
 * jamais l'original. Organisation = celle du slug ; fonction porte_a_porte exigée ; tout refus = 404 sans raison.
 */
import { NextResponse } from "next/server";
import { cleTeleversement } from "@/lib/storage";
import { miniature, servirFichier } from "@/lib/file-serve";
import { estHeic, versionAffichable } from "@/lib/images/heic";
import { orgDeLigne } from "@/lib/organisation/ligne";
import { avecOrganisation } from "@/lib/organisation/contexte";
import { organisationDisponible } from "@/lib/organisation/statut";
import { refusFonction } from "@/lib/acces/garde";
import { documentPublicDeCarte } from "@/lib/pap/motivation-donnees";
import { slugValide } from "@/lib/pap/vendeurs";
import { journal } from "@/lib/journal";

export const dynamic = "force-dynamic";

const LARGEURS = [160, 320, 640, 960];
const introuvable = () => NextResponse.json({ error: "Introuvable" }, { status: 404, headers: { "X-Robots-Tag": "noindex" } });

export async function GET(request: Request, { params }: { params: { slug: string; docId: string } }) {
  if (!slugValide(params.slug) || !/^[a-z0-9]{10,40}$/i.test(params.docId)) return introuvable();
  const orgId = await orgDeLigne("VendeurPap", "slug", params.slug);
  if (!orgId || !(await organisationDisponible(orgId))) return introuvable();
  return avecOrganisation(orgId, async () => {
    // Fonction absente : 404 (page publique, aucune raison donnée).
    if (await refusFonction("porte_a_porte", request, orgId)) return introuvable();
    const doc = await documentPublicDeCarte(orgId, params.slug, params.docId);
    if (!doc) return introuvable();
    const demandee = Number(new URL(request.url).searchParams.get("w")) || 640;
    const w = LARGEURS.reduce((a, b) => (Math.abs(b - demandee) < Math.abs(a - demandee) ? b : a));
    try {
      let cle = cleTeleversement(doc.cheminFichier);
      if (estHeic(doc.type, doc.cheminFichier)) cle = await versionAffichable(doc.cheminFichier);
      const r = await servirFichier(await miniature(cle, doc.id, w), { type: "image/webp", filename: `photo-${doc.id}.webp` });
      r.headers.set("X-Robots-Tag", "noindex");
      r.headers.set("X-Content-Type-Options", "nosniff");
      r.headers.set("Cache-Control", "public, max-age=3600");
      return r;
    } catch (e) {
      journal.warn(`[pap] carte QR : photo ${doc.id} non servie`, (e as Error).message);
      return introuvable();
    }
  });
}
