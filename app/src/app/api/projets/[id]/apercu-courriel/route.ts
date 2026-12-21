import { NextResponse } from "next/server";
import type { Role } from "@prisma/client";
import { auth } from "@/auth";
import { refusFonction } from "@/lib/acces/garde";
import { can } from "@/lib/securite/permissions";
import { projetVisible } from "@/lib/securite/acces-projet";
import { apercuConfirmation } from "@/lib/projects/envoi-confirmation";

export const dynamic = "force-dynamic";

/**
 * Module 16 — aperçu du courriel de confirmation d'un projet (onglet Démarrage, bouton « Aperçu du courriel »).
 * Lecture seule : rien ne part. Le courriel contient des montants : réservé aux rôles qui voient les finances.
 */
export async function GET(request: Request, { params }: { params: { id: string } }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ ok: false, error: "Non autorisé" }, { status: 401 });
  const refus = await refusFonction("demarrage_projet", request); // module 13 R6
  if (refus) return refus;
  const user = { id: session.user.id, role: session.user.role as Role };
  if (!can(user, "lire", "projets") || !can(user, "lire", "factures")) return NextResponse.json({ ok: false, error: "Accès refusé" }, { status: 403 });
  if (!(await projetVisible(user, params.id))) return NextResponse.json({ ok: false, error: "Accès refusé" }, { status: 403 });
  const a = await apercuConfirmation(params.id);
  if (!a.ok) return NextResponse.json(a, { status: 404 });
  return NextResponse.json(a, { headers: { "Cache-Control": "no-store" } });
}
