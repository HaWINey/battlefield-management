import { NextResponse } from "next/server";
import { soumettreReference, verifierLienReferer } from "@/lib/partenaires/reference";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { reponseIndisponible } from "@/lib/organisation/statut";

export const dynamic = "force-dynamic";
const TAILLE_MAX = 3_000_000;

/** Formulaire de référence (lien personnel signé HMAC du partenaire). POST { champs, mode, signature }. */
async function _POST(request: Request, { params }: { params: { rid: string; sig: string } }) {
  if (!verifierLienReferer(params.rid, params.sig)) return NextResponse.json({ erreurs: ["Lien invalide."] }, { status: 403 });
  if (Number(request.headers.get("content-length") ?? 0) > TAILLE_MAX) return NextResponse.json({ erreurs: ["Requête trop volumineuse."] }, { status: 413 });
  const texte = await request.text();
  if (texte.length > TAILLE_MAX) return NextResponse.json({ erreurs: ["Requête trop volumineuse."] }, { status: 413 });
  let body: { champs?: unknown; mode?: unknown; signature?: unknown };
  try {
    body = JSON.parse(texte);
  } catch {
    return NextResponse.json({ erreurs: ["Requête invalide."] }, { status: 400 });
  }
  const ip = request.headers.get("cf-connecting-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
  const issue = await soumettreReference(params.rid, {
    champs: body?.champs && typeof body.champs === "object" ? (body.champs as Record<string, unknown>) : {},
    mode: typeof body?.mode === "string" ? body.mode : "",
    signaturePng: typeof body?.signature === "string" ? body.signature : "",
    ip,
  });
  if (!issue.ok) return NextResponse.json({ erreurs: issue.erreurs }, { status: 400 });
  return NextResponse.json({ ok: true, mode: issue.mode, lienEnvoye: issue.lienEnvoye });
}

export async function POST(a0: Parameters<typeof _POST>[0], a1: Parameters<typeof _POST>[1]) {
  return dansOrgDeLigne("Referrer", "id", a1.params.rid, () => _POST(a0, a1), () => reponseIndisponible());
}
