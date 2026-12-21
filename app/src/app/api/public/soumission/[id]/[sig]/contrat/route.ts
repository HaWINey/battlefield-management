import { NextResponse } from "next/server";
import { verifyQuoteToken } from "@/lib/public-link";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { reponseIndisponible } from "@/lib/organisation/statut";
import { prismaOrg } from "@/lib/organisation/db";
import { chargerContrat, contratPourSignature } from "@/lib/contrat/service";
import { contratHtml } from "@/lib/contrat/rendu-html";
import { avecChoixParRoles, contexteOptions, montantsSelection } from "@/lib/soumissions/selection-publique";

export const dynamic = "force-dynamic";

/**
 * Plan 24 phase 2 : contrat d'entreprise rempli avec la sélection d'options EN COURS sur la page de signature
 * (prix forfaitaire, acompte, versements). GET ?options=id1,id2. Lecture seule : rien n'est écrit, la validation du
 * contrat par l'admin (empreinte) se vérifie SANS la sélection, comme à la signature. Lien signé = accès.
 */
async function _GET(request: Request, { params }: { params: { id: string; sig: string } }) {
  if (!verifyQuoteToken(params.id, params.sig)) return NextResponse.json({ error: "Lien invalide" }, { status: 403 });
  const { db } = await prismaOrg();
  const quote = await db.quote.findUnique({
    where: { id: params.id },
    select: { signedAt: true, aiDraft: true, lignes: { orderBy: { ordre: "asc" }, select: { id: true, description: true, montant: true, role: true, groupe: true, requiert: true, parDefaut: true } } },
  });
  if (!quote) return NextResponse.json({ error: "Introuvable" }, { status: 404 });
  if (quote.signedAt) return NextResponse.json({ error: "Cette soumission est déjà signée." }, { status: 409 });
  const c = contexteOptions(quote.lignes, quote.aiDraft);
  if (!avecChoixParRoles(c)) return NextResponse.json({ error: "Aucune option à choisir." }, { status: 400 });
  const ids = (new URL(request.url).searchParams.get("options") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const m = montantsSelection(c, ids);
  if (!m.ok) return NextResponse.json({ error: m.erreur }, { status: 400 });
  const pret = await contratPourSignature(params.id).catch(() => null);
  if (!pret?.pret) return NextResponse.json({ error: "Contrat pas prêt." }, { status: 409 });
  const etat = await chargerContrat(params.id, { totaux: { sousTotal: m.ht, tps: m.tps, tvq: m.tvq, total: m.ttc } });
  if (!etat) return NextResponse.json({ error: "Contrat indisponible." }, { status: 409 });
  return NextResponse.json({ html: contratHtml(etat.blocs) }, { headers: { "Cache-Control": "no-store" } });
}

export async function GET(a0: Parameters<typeof _GET>[0], a1: Parameters<typeof _GET>[1]) {
  return dansOrgDeLigne("Quote", "id", a1.params.id, () => _GET(a0, a1), () => reponseIndisponible(true));
}
