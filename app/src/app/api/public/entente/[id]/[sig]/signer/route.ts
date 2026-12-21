import { NextResponse } from "next/server";
import { signerEntente, verifierSignatureEntente, type ChampsEntente } from "@/lib/partenaires/entente";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { reponseIndisponible } from "@/lib/organisation/statut";

export const dynamic = "force-dynamic";

/** Corps max : la signature PNG (≤ 2 Mo, ≈ 2,7 Mo en base64) + les champs. */
const TAILLE_MAX = 3_000_000;
const CLES: (keyof ChampsEntente)[] = ["nom", "entreprise", "permis", "adresse", "telephone", "courriel"];

/**
 * Signature publique d'une entente de référencement (lien signé HMAC du courriel).
 * POST { champs, consentement, signature } → { ok } ou 400 { erreurs }.
 * Toute la validation métier est dans signerEntente (lib/partenaires/entente.ts).
 */
async function _POST(request: Request, { params }: { params: { id: string; sig: string } }) {
  if (!verifierSignatureEntente(params.id, params.sig)) {
    return NextResponse.json({ erreurs: ["Lien invalide."] }, { status: 403 });
  }

  const annonce = Number(request.headers.get("content-length") ?? 0);
  if (annonce > TAILLE_MAX) return NextResponse.json({ erreurs: ["Requête trop volumineuse."] }, { status: 413 });
  const texte = await request.text();
  if (texte.length > TAILLE_MAX) return NextResponse.json({ erreurs: ["Requête trop volumineuse."] }, { status: 413 });

  let body: { champs?: unknown; consentement?: unknown; signature?: unknown };
  try {
    body = JSON.parse(texte);
  } catch {
    return NextResponse.json({ erreurs: ["Requête invalide."] }, { status: 400 });
  }
  if (!body || typeof body !== "object") return NextResponse.json({ erreurs: ["Requête invalide."] }, { status: 400 });

  // Seulement des chaînes : signerEntente fait .slice() sur chaque champ.
  const brut = (body.champs && typeof body.champs === "object" ? body.champs : {}) as Record<string, unknown>;
  const champs = Object.fromEntries(CLES.map((k) => [k, typeof brut[k] === "string" ? brut[k] : ""])) as unknown as ChampsEntente;

  const ip =
    request.headers.get("cf-connecting-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    null;

  const issue = await signerEntente(params.id, {
    champs,
    consentement: body.consentement === true,
    signaturePng: typeof body.signature === "string" ? body.signature : "",
    ip,
  });
  if (!issue.ok) return NextResponse.json({ erreurs: issue.erreurs }, { status: 400 });
  return NextResponse.json({ ok: true });
}

export async function POST(a0: Parameters<typeof _POST>[0], a1: Parameters<typeof _POST>[1]) {
  return dansOrgDeLigne("EntentePartenaire", "id", a1.params.id, () => _POST(a0, a1), () => reponseIndisponible());
}
