import { refusFonction } from "@/lib/acces/garde";
import { randomUUID } from "node:crypto";
import { getIdentite } from "@/lib/organisation/parametres";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prismaOrg } from "@/lib/organisation/db";
import { chargerFiche } from "@/lib/fiches/donnees";
import { reserverAppelIa } from "@/lib/ia-quota";
import { extractJson, messageErreurIa } from "@/lib/llm";
import { construireConsigne } from "@/lib/fiches/analyse-photos/consigne";
import { ErreurImages, MAX_PHOTOS, preparerImages } from "@/lib/fiches/analyse-photos/images";
import { appelerModeleVision } from "@/lib/fiches/analyse-photos/modele";
import { validerProposition } from "@/lib/fiches/analyse-photos/proposition";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * « Remplir à partir de photos » : analyse les photos (et le plan coté) d'une fiche de CUISINE et
 * renvoie une PROPOSITION à réviser. N'ÉCRIT RIEN — ni dans la fiche, ni dans aucune table — à part
 * l'entrée « Appel IA — … » du compteur (lib/ia-quota.ts). Les éléments acceptés entrent ensuite
 * dans l'éditeur ouvert, côté navigateur ; c'est sa sauvegarde habituelle qui enregistre.
 *
 * Corps : { photos: { id, mur }[] (mur = numéro du mur que la photo montre, null = vue d'ensemble ;
 * un simple id est accepté = mur non précisé), plan: string | null }. Les Documents doivent
 * appartenir au lead ou au client de la fiche.
 */
const ROLES_AUTORISES = ["SUPERADMIN", "ADMIN", "OFFICE"];
const ID = /^[a-z0-9]{10,40}$/i;

export async function POST(request: Request, { params }: { params: { id: string } }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const refusAcces = await refusFonction("ia_ocr_documents", request); // module 13 R6
  if (refusAcces) return refusAcces;
  if (!ROLES_AUTORISES.includes(session.user.role)) return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
  if (!process.env.OPENROUTER_API_KEY) return NextResponse.json({ error: "OPENROUTER_API_KEY non configurée." }, { status: 503 });

  const corps = (await request.json().catch(() => null)) as { photos?: unknown; plan?: unknown } | null;
  const murDePhoto = new Map<string, number | null>();
  for (const x of Array.isArray(corps?.photos) ? corps!.photos : []) {
    const o = typeof x === "string" ? { id: x, mur: null } : ((x ?? {}) as { id?: unknown; mur?: unknown });
    if (typeof o.id !== "string" || !ID.test(o.id) || murDePhoto.has(o.id)) continue;
    if (o.mur !== null && o.mur !== undefined && !(Number.isInteger(o.mur) && (o.mur as number) >= 1)) {
      return NextResponse.json({ error: "Mur indiqué pour une photo : numéro invalide." }, { status: 400 });
    }
    murDePhoto.set(o.id, (o.mur as number | null | undefined) ?? null);
  }
  const photosIds = [...murDePhoto.keys()];
  const planId = typeof corps?.plan === "string" && ID.test(corps.plan) ? corps.plan : null;
  if (!photosIds.length && !planId) return NextResponse.json({ error: "Choisissez au moins une photo ou un plan." }, { status: 400 });
  if (photosIds.length > MAX_PHOTOS) return NextResponse.json({ error: `${MAX_PHOTOS} photos au maximum par analyse.` }, { status: 400 });

  const fiche = await chargerFiche(params.id);
  if (!fiche) return NextResponse.json({ error: "Fiche introuvable." }, { status: 404 });
  if (fiche.saisie.type !== "CUISINE") return NextResponse.json({ error: "Pour l'instant, l'analyse de photos ne sert qu'aux cuisines." }, { status: 422 });
  if ([...murDePhoto.values()].some((m) => m !== null && m > fiche.saisie.murs.length)) {
    return NextResponse.json({ error: `Mur indiqué pour une photo : la fiche a ${fiche.saisie.murs.length} murs.` }, { status: 400 });
  }

  // Documents : seulement ceux du lead ou du client de CETTE fiche.
  const proprietaires = [fiche.leadId && { leadId: fiche.leadId }, fiche.clientId && { clientId: fiche.clientId }].filter(Boolean) as object[];
  const ids = [...photosIds.filter((x) => x !== planId), ...(planId ? [planId] : [])];
  const docs = proprietaires.length
    ? await (await prismaOrg()).db.document.findMany({ where: { id: { in: ids }, OR: proprietaires }, select: { id: true, nom: true, type: true, cheminFichier: true } })
    : [];
  if (docs.length !== ids.length) return NextResponse.json({ error: "Photo ou plan introuvable dans le dossier de cette fiche." }, { status: 404 });
  const parId = new Map(docs.map((d) => [d.id, d]));

  try {
    // Conversion d'abord (gratuite) : un fichier illisible ne coûte pas d'appel.
    const photosRetenues = photosIds.filter((x) => x !== planId);
    const images = await preparerImages(photosRetenues.map((x) => parId.get(x)!), planId ? parId.get(planId)! : null);
    const reserve = await reserverAppelIa(session.user, "analyse_fiche");
    if (!reserve.ok) return NextResponse.json({ error: reserve.message }, { status: 429 });

    // Les photos sont numérotées dans l'ordre reçu (preparerImages) : la n-ième photo porte le mur indiqué pour elle.
    const { systeme, utilisateur } = construireConsigne(await getIdentite(), fiche.saisie, images.map((i) => ({ numero: i.numero, plan: i.plan, mur: i.plan ? null : murDePhoto.get(photosRetenues[i.numero - 1]) ?? null })));
    const brut = extractJson<unknown>(await appelerModeleVision(systeme, utilisateur, images));
    if (!brut) return NextResponse.json({ error: "L'IA n'a pas renvoyé une réponse lisible. Réessayez." }, { status: 502 });

    const proposition = validerProposition(brut, fiche.saisie, randomUUID);
    return NextResponse.json({ ok: true, proposition, images: images.length }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof ErreurImages) return NextResponse.json({ error: e.message }, { status: 422 });
    if ((e as Error)?.name === "AbortError") {
      return NextResponse.json({ error: "L'analyse a pris trop de temps (plus de 85 s). Réessayez avec moins de photos." }, { status: 504 });
    }
    return NextResponse.json({ error: messageErreurIa(e, "l'analyse de photos").slice(0, 300) }, { status: 502 });
  }
}
