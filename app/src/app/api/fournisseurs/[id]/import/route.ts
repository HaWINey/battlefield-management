import { refusFonction } from "@/lib/acces/garde";
import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { prismaOrg } from "@/lib/organisation/db";
import { recordAudit } from "@/lib/audit";
import { lireListePrix } from "@/lib/catalogue/import-liste";

export const dynamic = "force-dynamic";

/** Import d'une liste de prix (CSV / Excel) dans le catalogue d'un fournisseur — rang 3 « IMPORT_COMPTE_PRO ». */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ ok: false, error: "Non autorisé" }, { status: 401 });
  const refusAcces = await refusFonction("demandes_prix_fournisseurs", req); // module 13 R6
  if (refusAcces) return refusAcces;
  const role = session?.user?.role;
  if (!session?.user || !["SUPERADMIN", "ADMIN", "OFFICE"].includes(role ?? "")) return NextResponse.json({ ok: false, error: "Non autorisé" }, { status: 401 });
  const { db } = await prismaOrg();
  const v = await db.vendor.findUnique({ where: { id: params.id }, select: { id: true, nom: true } });
  if (!v) return NextResponse.json({ ok: false, error: "Fournisseur introuvable" }, { status: 404 });
  const fd = await req.formData().catch(() => null);
  const f = fd?.get("fichier");
  if (!(f instanceof File) || !f.size) return NextResponse.json({ ok: false, error: "Choisissez un fichier CSV ou Excel." }, { status: 400 });
  if (f.size > 20 * 1024 * 1024) return NextResponse.json({ ok: false, error: "Fichier trop gros (20 Mo au plus)." }, { status: 400 });
  const { lignes, ignorees, erreur } = lireListePrix(Buffer.from(await f.arrayBuffer()));
  if (erreur) return NextResponse.json({ ok: false, error: erreur }, { status: 400 });
  const maintenant = new Date();
  let crees = 0, maj = 0;
  for (const l of lignes) {
    const existant = await prisma.productListing.findUnique({ where: { vendorId_sku: { vendorId: v.id, sku: l.sku } }, select: { id: true } });
    const data = { nomProduit: l.nomProduit, prix: l.prix, uniteVente: l.uniteVente, marque: l.marque, categorie: l.categorie, source: "IMPORT_COMPTE_PRO", actif: true, recupereLe: maintenant, enSpecial: false, prixRegulier: null };
    if (existant) { await prisma.productListing.update({ where: { id: existant.id }, data }); maj++; }
    else { await prisma.productListing.create({ data: { ...data, vendorId: v.id, sku: l.sku } }); crees++; }
  }
  await recordAudit({ entityType: "FOURNISSEUR", entityId: v.id, action: "UPDATE", user: { id: session.user.id!, name: session.user.name, email: session.user.email }, summary: `Liste de prix importée (${f.name}) : ${crees} nouveau(x), ${maj} mis à jour, ${ignorees} ligne(s) ignorée(s)` });
  return NextResponse.json({ ok: true, crees, maj, ignorees });
}
