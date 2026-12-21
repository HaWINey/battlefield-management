import { refusFonction } from "@/lib/acces/garde";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { genererDossierPlans, scenesDossierPlans } from "@/lib/fiches/dossier-pdf";
import { MAX_IMAGES, RefusVues, verifierTailleCorps } from "@/lib/fiches/dossier-vues";
import { uniteDepuisMemoire } from "@/lib/fiches/unites";

export const dynamic = "force-dynamic";

/**
 * Dossier de plans (PDF client) d'un lead ou d'un client, fabriqué À LA DEMANDE et renvoyé directement :
 * rien n'est stocké. /api n'est pas couvert par le middleware : on vérifie ici la session
 * ET le rôle (bureau seulement — pas le terrain), comme les fiches de mesures elles-mêmes.
 * AUCUN PRIX : le dossier ne lit que les mesures (voir lib/fiches/dossier.ts).
 *
 * Deux passes :
 *   { étape: "scenes" }        → JSON : pour chaque page de plan, clé + titre + scène 3D (construite ici) ;
 *   { étape: "pdf" } ou absent → le PDF ; `vues` facultatif = [{ cle, image }] (images PNG en data URL),
 *                                 validées et ré-encodées (lib/fiches/dossier-vues.ts).
 * Limites : 16 Mo de corps, 36 images (413 au-delà). Rien n'est écrit sur disque.
 */
const ROLES_AUTORISES = ["SUPERADMIN", "ADMIN", "OFFICE"];

export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }
  const refusAcces = await refusFonction("fiches", request); // module 13 R6
  if (refusAcces) return refusAcces;
  if (!ROLES_AUTORISES.includes(session.user.role)) {
    return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
  }

  let corps: { leadId?: unknown; clientId?: unknown; unite?: unknown; etape?: unknown; vues?: unknown };
  try {
    // Taille vérifiée AVANT de lire le corps en entier (en-tête), puis sur le texte réellement reçu.
    verifierTailleCorps(Number(request.headers.get("content-length")) || 0);
    const texte = await request.text();
    verifierTailleCorps(Buffer.byteLength(texte));
    corps = JSON.parse(texte);
    if (!corps || typeof corps !== "object") throw new Error("corps");
  } catch (e) {
    if (e instanceof RefusVues) return NextResponse.json({ error: e.message }, { status: e.statut });
    return NextResponse.json({ error: "Requête invalide" }, { status: 400 });
  }
  if (Array.isArray(corps.vues) && corps.vues.length > MAX_IMAGES) {
    return NextResponse.json({ error: `Trop d'images : ${MAX_IMAGES} vues 3D au maximum.` }, { status: 413 });
  }
  // Exactement UN identifiant : un lead (page lead) OU un client (page client).
  const id = (v: unknown) => (typeof v === "string" && /^[a-z0-9]{10,40}$/i.test(v) ? v : null);
  const leadId = id(corps.leadId);
  const clientId = id(corps.clientId);
  if (!leadId === !clientId) return NextResponse.json({ error: "Lead ou client manquant" }, { status: 400 });
  const unite = uniteDepuisMemoire(typeof corps.unite === "string" ? corps.unite : null);

  const cible = leadId ? { leadId } : { clientId: clientId! };
  const introuvable = leadId ? "Lead introuvable" : "Client introuvable";

  if (corps.etape === "scenes") {
    const pages = await scenesDossierPlans(cible, unite);
    if (!pages) return NextResponse.json({ error: introuvable }, { status: 404 });
    return NextResponse.json({ pages }, { headers: { "Cache-Control": "no-store" } });
  }
  if (corps.etape !== undefined && corps.etape !== "pdf") return NextResponse.json({ error: "Étape inconnue" }, { status: 400 });

  let r: Awaited<ReturnType<typeof genererDossierPlans>>;
  try {
    r = await genererDossierPlans(cible, unite, corps.vues);
  } catch (e) {
    if (e instanceof RefusVues) return NextResponse.json({ error: e.message }, { status: e.statut });
    throw e;
  }
  if (!r) return NextResponse.json({ error: introuvable }, { status: 404 });
  if (r.vide) return NextResponse.json({ error: "Aucune fiche de mesures." }, { status: 422 });

  return new NextResponse(new Uint8Array(r.pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${r.nomFichier}"`,
      "Content-Length": String(r.pdf.length),
      "Cache-Control": "no-store",
    },
  });
}
