import sharp from "sharp";
import { NextResponse } from "next/server";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { reponseIndisponible } from "@/lib/organisation/statut";
import { verifyProjectToken } from "@/lib/public-link";
import { signerAvenant } from "@/lib/projects/avenant-client";
import { texterAdmin, lienCrm } from "@/lib/notify-admin";
import { ignorerErreur } from "@/lib/journal";

export const dynamic = "force-dynamic";

const non = (error: string, status: number) => NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Signature en ligne d'un avenant par le client (page de suivi du projet). Accès : jeton HMAC du PROJET et avenant de CE
 * projet au statut ENVOYE (lib/projects/avenant-client.ts → signerAvenant, réservation atomique). Mêmes contrôles de
 * l'image que la signature d'une soumission (PNG, taille, jamais une zone vide).
 */
async function _POST(request: Request, { params }: { params: { id: string; sig: string; avId: string } }) {
  let body: { nom?: string; signature?: string; totalAttendu?: number };
  try {
    body = await request.json();
  } catch {
    return non("Requête invalide", 400);
  }
  const nom = (body.nom ?? "").toString().trim().slice(0, 120);
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec((body.signature ?? "").toString());
  if (!nom) return non("Nom requis", 400);
  if (!m) return non("Signature manquante", 400);
  const png = Buffer.from(m[1], "base64");
  if (png.length < 500 || png.length > 2_000_000) return non("Signature invalide", 400);
  try {
    const { channels } = await sharp(png).stats();
    if (channels.length === 4 && channels[3].max === 0) return non("Signature vide : tracez votre signature dans la zone prévue, puis réessayez.", 400);
  } catch {
    return non("Signature invalide", 400);
  }
  const ip = request.headers.get("cf-connecting-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
  const r = await signerAvenant(params.id, params.avId, { nom, png, ip, totalAttendu: typeof body.totalAttendu === "number" ? body.totalAttendu : null });
  if (!r.ok) return non(r.error, r.code);
  // Au mieux, après la signature : texto à l'équipe (jamais de montant dans un texto).
  void texterAdmin(`Avenant ${r.numero} SIGNÉ par ${nom} (${r.nomProjet.slice(0, 60)}).${r.impactJours > 0 ? ` +${r.impactJours} j à l'échéancier.` : ""} ${lienCrm(`/projets/${params.id}`)}`, { cle: `avenant-signe:${params.avId}` }).catch(ignorerErreur("avenant-signe:texto"));
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(a0: Parameters<typeof _POST>[0], a1: Parameters<typeof _POST>[1]) {
  if (!verifyProjectToken(a1.params.id, a1.params.sig)) return non("Lien invalide", 403);
  return dansOrgDeLigne("Project", "id", a1.params.id, () => _POST(a0, a1), () => reponseIndisponible());
}
