import { refusFonction } from "@/lib/acces/garde";
import { NextResponse } from "next/server";
import { reserverAppelIa } from "@/lib/ia-quota";
import { auth } from "@/auth";
import { extractLeadFromImage, extractLeadFromText } from "@/lib/lead-scan-ai";
import { messageErreurIa } from "@/lib/llm";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Scan IA d'un lead : photo (vision), PDF (texte extrait) ou texte collé. */
export async function POST(request: Request) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const refusAcces = await refusFonction("ia_ocr_documents", request); // module 13 R6
  if (refusAcces) return refusAcces;
  const role = session?.user?.role;
  if (!session?.user || !role || !["SUPERADMIN", "ADMIN", "OFFICE"].includes(role)) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }
  if (!process.env.OPENROUTER_API_KEY) {
    return NextResponse.json({ error: "OPENROUTER_API_KEY non configurée." }, { status: 503 });
  }

  const contentType = request.headers.get("content-type") ?? "";
  const user = session.user;
  /** Compteur d'appels (lib/ia-quota.ts), juste avant l'appel au modèle ; null = autorisé. */
  const plafond = async () => {
    const r = await reserverAppelIa(user, "scan_lead");
    return r.ok ? null : NextResponse.json({ error: r.message }, { status: 429 });
  };
  try {
    if (contentType.includes("application/json")) {
      const body = await request.json().catch(() => ({}));
      const text = typeof body.text === "string" ? body.text.trim() : "";
      if (text.length < 10) return NextResponse.json({ error: "Texte trop court." }, { status: 400 });
      const refus = await plafond();
      if (refus) return refus;
      return NextResponse.json({ ok: true, data: await extractLeadFromText(text) });
    }

    const fd = await request.formData();
    const file = fd.get("file");
    if (!(file instanceof File) || file.size === 0) {
      return NextResponse.json({ error: "Aucun fichier" }, { status: 400 });
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    const type = file.type || "";

    if (type.startsWith("image/")) {
      const sharp = (await import("sharp")).default;
      const jpeg = await sharp(buffer)
        .rotate()
        .resize({ width: 1600, withoutEnlargement: true })
        .jpeg({ quality: 82 })
        .toBuffer();
      const refus = await plafond();
      if (refus) return refus;
      return NextResponse.json({ ok: true, data: await extractLeadFromImage(jpeg.toString("base64"), "image/jpeg") });
    }
    if (type === "application/pdf") {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const pdfParse = require("pdf-parse/lib/pdf-parse.js");
      const parsed = await pdfParse(buffer).catch(() => null);
      const text = parsed?.text?.trim();
      if (!text || text.length < 10) {
        return NextResponse.json({ error: "PDF sans texte lisible — essayez une photo." }, { status: 422 });
      }
      const refus = await plafond();
      if (refus) return refus;
      return NextResponse.json({ ok: true, data: await extractLeadFromText(text) });
    }
    return NextResponse.json({ error: `Type non supporté : ${type}` }, { status: 415 });
  } catch (e) {
    return NextResponse.json({ error: messageErreurIa(e, "le scan de leads").slice(0, 300) }, { status: 502 });
  }
}
