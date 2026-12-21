/**
 * L5-08 — réponses communes des routes /api/kiosque/* (tablette sans session) : JSON jamais mis en cache, témoin
 * httpOnly du jeton d'appareil, refus de l'appareil. Aucune donnée de l'organisation dans un refus.
 */
import { NextResponse } from "next/server";
import { CHEMIN_TEMOIN, DUREE_TEMOIN_S, TEMOIN_KIOSQUE } from "./pur";
import type { VerificationAppareil } from "./appareil";

const ENTETES = { "cache-control": "no-store", "x-robots-tag": "noindex", "referrer-policy": "no-referrer" };

export const json = (corps: unknown, status = 200) => NextResponse.json(corps, { status, headers: ENTETES });

/** Pose (ou prolonge) le témoin de l'appareil : httpOnly, Secure, SameSite strict, limité à /api/kiosque. */
export function poserTemoin(res: NextResponse, jeton: string): NextResponse {
  res.cookies.set(TEMOIN_KIOSQUE, jeton, { httpOnly: true, secure: true, sameSite: "strict", path: CHEMIN_TEMOIN, maxAge: DUREE_TEMOIN_S });
  return res;
}

export const MESSAGES_REFUS: Record<Exclude<VerificationAppareil, { ok: true }>["raison"], string> = {
  inconnu: "Cet appareil n'est pas appairé.",
  revoque: "Cet appareil a été révoqué par le bureau.",
  indisponible: "Le pointage est temporairement indisponible.",
  fonction: "Le pointage n'est pas inclus dans l'accès de l'entreprise.",
};

/** Refus de l'appareil : 401 (pas / plus appairé) ou 503 / 403 ; le témoin d'un appareil inconnu ou révoqué est effacé. */
export function refusAppareil(raison: Exclude<VerificationAppareil, { ok: true }>["raison"]): NextResponse {
  const status = raison === "indisponible" ? 503 : raison === "fonction" ? 403 : 401;
  const res = json({ error: MESSAGES_REFUS[raison], raison }, status);
  if (raison === "inconnu" || raison === "revoque") res.cookies.set(TEMOIN_KIOSQUE, "", { httpOnly: true, secure: true, sameSite: "strict", path: CHEMIN_TEMOIN, maxAge: 0 });
  return res;
}

/**
 * Anti-CSRF des POST de la tablette (en plus du témoin SameSite strict) : corps JSON EXIGÉ (un formulaire d'un autre
 * site ne peut pas envoyer application/json sans requête préalable CORS) et en-tête Origin EXIGÉE, égale à l'hôte de
 * la requête. Derrière le tunnel Cloudflare, l'hôte est lu comme la route du chat interne (en production) :
 * x-forwarded-host, host, ou l'hôte de AUTH_URL. Rend une réponse 403, ou null si la requête est permise.
 */
export function refusOrigine(req: Request): NextResponse | null {
  const type = (req.headers.get("content-type") ?? "").toLowerCase();
  if (!type.startsWith("application/json")) return json({ error: "Requête refusée." }, 403);
  const o = req.headers.get("origin");
  if (!o) return json({ error: "Requête refusée." }, 403);
  let hote: string;
  try {
    hote = new URL(o).host;
  } catch {
    return json({ error: "Requête refusée." }, 403);
  }
  let auth: string | null = null;
  try {
    auth = process.env.AUTH_URL ? new URL(process.env.AUTH_URL).host : null;
  } catch {
    auth = null;
  }
  const permis = [req.headers.get("x-forwarded-host"), req.headers.get("host"), auth].filter((h): h is string => !!h);
  return permis.includes(hote) ? null : json({ error: "Requête refusée." }, 403);
}
