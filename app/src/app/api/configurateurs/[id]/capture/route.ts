import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { refusFonction } from "@/lib/acces/garde";
import { journal } from "@/lib/journal";
import { enregistrerCapture, ErreurConfigurateur, MAX_CAPTURE } from "@/lib/configurateur-3d/serveur/service";

export const dynamic = "force-dynamic";

const ROLES_AUTORISES = ["SUPERADMIN", "ADMIN", "OFFICE"];

/**
 * Capture 3D d'une vue, envoyée par l'éditeur interne après chaque version (le serveur n'a pas de WebGL) :
 * sert à l'aperçu pour Claude (configurateur_apercu) et au rendu IA. Corps : FormData { vue, version, image (PNG) }.
 */
export async function POST(request: Request, { params }: { params: { id: string } }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const refus = await refusFonction("fiches", request);
  if (refus) return refus;
  if (!ROLES_AUTORISES.includes(session.user.role)) return NextResponse.json({ error: "Accès refusé" }, { status: 403 });
  if (Number(request.headers.get("content-length") ?? 0) > MAX_CAPTURE + 100_000) return NextResponse.json({ error: "Capture trop lourde." }, { status: 413 });
  const fd = await request.formData().catch(() => null);
  const image = fd?.get("image");
  if (!fd || !image || typeof image !== "object" || !("arrayBuffer" in image)) return NextResponse.json({ error: "Capture manquante." }, { status: 400 });
  try {
    const r = await enregistrerCapture(params.id, String(fd.get("vue") ?? ""), Buffer.from(await (image as Blob).arrayBuffer()), Number(fd.get("version")));
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    if (e instanceof ErreurConfigurateur) return NextResponse.json({ error: e.message }, { status: 400 });
    journal.error("[configurateur] capture :", e);
    return NextResponse.json({ error: "Capture non enregistrée." }, { status: 500 });
  }
}
