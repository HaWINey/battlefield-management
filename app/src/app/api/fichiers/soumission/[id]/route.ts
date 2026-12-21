import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { getQuotePdfBuffer } from "@/lib/pdf/render-quote";

export const dynamic = "force-dynamic";

/**
 * Navigateur de fichiers : PDF d'une soumission du CRM (celui téléversé s'il existe, sinon fabriqué
 * à la demande — rien n'est stocké). Bureau seulement. `?download=1` = téléchargement.
 */
export async function GET(request: Request, { params }: { params: { id: string } }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  if (!["SUPERADMIN", "ADMIN", "OFFICE"].includes(session.user.role)) return NextResponse.json({ error: "Réservé au bureau" }, { status: 403 });
  const pdf = await getQuotePdfBuffer(params.id);
  if (!pdf) return NextResponse.json({ error: "Introuvable" }, { status: 404 });
  const telecharger = new URL(request.url).searchParams.get("download") === "1";
  return new Response(new Uint8Array(pdf.buffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${telecharger ? "attachment" : "inline"}; filename="${pdf.filename.replace(/[^\w.-]/g, "_")}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
