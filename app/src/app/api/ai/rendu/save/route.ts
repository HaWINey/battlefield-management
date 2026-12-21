import { refusFonction } from "@/lib/acces/garde";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { enregistrerRendu } from "@/lib/rendus/ia";

const ROLES_AUTORISES = ["SUPERADMIN", "ADMIN", "OFFICE"];

/**
 * Sauvegarde un rendu IA comme Document, classé dans « Rendus IA › {lead} » (lib/rendus/ia.ts, partagé avec le
 * connecteur). Deux sources : rendu OpenRouter (URL locale, lu au stockage) ou fichier Replicate (replicate.delivery
 * seulement, anti-SSRF). Exactement UNE fiche : lead OU client ; planche du même dossier.
 */
export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const refusAcces = await refusFonction("ia_visualiseur", request); // module 13 R6
  if (refusAcces) return refusAcces;
  const role = session?.user?.role;
  if (!session?.user || !role || !ROLES_AUTORISES.includes(role)) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }

  const corps = (await request.json().catch(() => null)) as { url?: unknown; leadId?: unknown; clientId?: unknown; piece?: unknown; plancheId?: unknown } | null;
  const texte = (v: unknown) => (typeof v === "string" ? v : "");
  const r = await enregistrerRendu(session.user, {
    url: texte(corps?.url),
    leadId: texte(corps?.leadId),
    clientId: texte(corps?.clientId),
    piece: texte(corps?.piece),
    plancheId: texte(corps?.plancheId),
  });
  return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: r.status });
}
