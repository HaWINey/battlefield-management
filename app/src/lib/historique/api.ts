import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { journal } from "@/lib/journal";
import { estEspacePlein, estQuotaDepasse } from "@/lib/acces/erreurs";
import { DepotRefuse } from "@/lib/historique/depot";
import { ErreurEnvoi } from "@/lib/fichiers/televersement";

/** Rôles qui déposent dans l'historique (comme l'estimateur). */
const ROLES = ["SUPERADMIN", "ADMIN", "OFFICE"];

export async function utilisateurDepot(): Promise<{ id: string } | null> {
  const session = await auth();
  if (!session?.user?.id || !ROLES.includes(session.user.role ?? "")) return null;
  return { id: session.user.id };
}

export function reponseErreurDepot(e: unknown): Response {
  if (e instanceof DepotRefuse || e instanceof ErreurEnvoi) return NextResponse.json({ ok: false, error: e.message }, { status: e instanceof DepotRefuse ? e.statut : e.status });
  if (estQuotaDepasse(e) || estEspacePlein(e)) return NextResponse.json({ ok: false, error: (e as Error).message }, { status: (e as { statut: number }).statut });
  journal.error("[historique] dépôt", e);
  return NextResponse.json({ ok: false, error: "Erreur inattendue pendant le dépôt." }, { status: 500 });
}
