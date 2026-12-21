/**
 * Plan 18 (docs/plan/18-porte-a-porte.md §8, T1.1) — garde commune des routes /api/pap/** : session (401), rôle
 * (403 : gestion = ADMIN/OFFICE ; terrain = + VENDEUR_PAP), organisation de la session. Chaque route appelle EN PLUS
 * `refusFonction("porte_a_porte", req, orgId)` (fonction du module, vérifiée par lib/acces/fonctions.test.ts).
 */
import { NextResponse } from "next/server";
import { currentUser, type SessionUser } from "@/lib/session";
import { getOrgId } from "@/lib/organisation/contexte";
import { journal } from "@/lib/journal";
import { estGestionnairePap, refusAccesPap, refusGestionPap } from "./acces";

export interface ContextePap {
  user: SessionUser;
  orgId: string;
  /** Gestion (ADMIN/OFFICE/SUPERADMIN) : aucun filtre ; sinon vendeur (ses territoires, ses leads). */
  gestion: boolean;
}

/** Contexte de la route, ou la réponse d'erreur (401/403) à renvoyer telle quelle. */
export async function contextePap(niveau: "terrain" | "gestion" = "terrain"): Promise<ContextePap | Response> {
  const user = await currentUser();
  if (!user) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const refus = niveau === "gestion" ? refusGestionPap(user) : refusAccesPap(user);
  if (refus) {
    journal.warn(`[pap] accès ${niveau} refusé au rôle ${user.role} (utilisateur ${user.id})`);
    return refus;
  }
  try {
    return { user, orgId: await getOrgId(), gestion: estGestionnairePap(user) };
  } catch {
    return NextResponse.json({ error: "Accès refusé." }, { status: 403 });
  }
}

/** Corps JSON (null si invalide ou trop gros). */
export async function lireJson<T>(req: Request, maxOctets = 1_000_000): Promise<T | null> {
  const n = Number(req.headers.get("content-length")) || 0;
  if (n > maxOctets) return null;
  const texte = await req.text().catch(() => "");
  if (!texte || Buffer.byteLength(texte) > maxOctets) return null;
  try {
    return JSON.parse(texte) as T;
  } catch {
    return null;
  }
}

export const erreur = (message: string, status = 400) => NextResponse.json({ error: message }, { status });

/** Nombre dans une requête (?minLat=…), null si absent ou invalide. */
export function nombre(v: string | null): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
