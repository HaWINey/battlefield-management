import { refusFonction } from "@/lib/acces/garde";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { sqlOrg } from "@/lib/prisma";
import { ORG_PLATEFORME_ID } from "@/lib/organisation/plateforme";

export const dynamic = "force-dynamic";

/** Taille logique de l'image (px) — l'outil de mesure s'appuie sur cette valeur. */
const TAILLE = 640;

function plafond(): number {
  const n = Number(process.env.CARTE_MAX_APPELS_MOIS);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 1000;
}

/**
 * R22 — Image satellite (Google Static Maps) pour mesurer une surface : relais serveur (la clé ne sort pas),
 * réservé au bureau, plafond mensuel (compteur AppSetting « carte:appels:AAAA-MM »). L'image n'est pas stockée.
 */
export async function GET(req: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const refusAcces = await refusFonction("estimateur_v2", req); // module 13 R6
  if (refusAcces) return refusAcces;
  if (!session?.user || !["SUPERADMIN", "ADMIN", "OFFICE"].includes(session.user.role ?? "")) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const cle = process.env.GOOGLE_PLACES_API_KEY;
  if (!cle) return NextResponse.json({ error: "GOOGLE_PLACES_API_KEY manquant" }, { status: 503 });
  const u = new URL(req.url).searchParams;
  const lat = Number(u.get("lat")), lng = Number(u.get("lng")), zoom = Math.round(Number(u.get("zoom") ?? 20));
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 85 || Math.abs(lng) > 180 || zoom < 15 || zoom > 21) return NextResponse.json({ error: "Paramètres invalides" }, { status: 400 });
  const mois = new Date().toISOString().slice(0, 7);
  const compteur = `carte:appels:${mois}`;
  // Réservation atomique (deux appels simultanés ne peuvent pas dépasser le plafond). Compteur de la
  // PLATEFORME (clé Google commune à toutes les organisations : lib/reglages.ts, CLES_PLATEFORME).
  const [{ n }] = await sqlOrg(ORG_PLATEFORME_ID).$queryRaw<{ n: number }[]>`
    insert into "AppSetting"("organizationId", key, value) values (${ORG_PLATEFORME_ID}, ${compteur}, '1')
    on conflict ("organizationId", key) do update set value = ("AppSetting".value::int + 1)::text
    returning value::int as n`;
  if (n > plafond()) {
    await sqlOrg(ORG_PLATEFORME_ID).$executeRaw`update "AppSetting" set value = (value::int - 1)::text where "organizationId" = ${ORG_PLATEFORME_ID} and key = ${compteur}`;
    return NextResponse.json({ error: `Plafond mensuel d'images satellite atteint (${plafond()}).` }, { status: 429 });
  }
  const url = `https://maps.googleapis.com/maps/api/staticmap?center=${lat.toFixed(7)},${lng.toFixed(7)}&zoom=${zoom}&size=${TAILLE}x${TAILLE}&scale=2&maptype=satellite&key=${encodeURIComponent(cle)}`;
  const r = await fetch(url, { signal: AbortSignal.timeout(10000) }).catch(() => null);
  if (!r?.ok) return NextResponse.json({ error: "Image satellite indisponible" }, { status: 502 });
  return new NextResponse(await r.arrayBuffer(), { headers: { "content-type": r.headers.get("content-type") ?? "image/png", "cache-control": "private, max-age=86400" } });
}
