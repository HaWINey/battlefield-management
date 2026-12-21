import { createElement } from "react";
import { NextResponse } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import type { Role } from "@prisma/client";
import { auth } from "@/auth";
import { refusFonction } from "@/lib/acces/garde";
import { can } from "@/lib/securite/permissions";
import { projetVisible } from "@/lib/securite/acces-projet";
import { prismaOrg } from "@/lib/organisation/db";
import { canEditFinance } from "@/lib/session";
import { listeAchats } from "@/lib/projects/lecture";
import { entreprisePdf } from "@/lib/marque/serveur";
import { ListeAchatPdf, type ListeAchatPdfData } from "@/lib/pdf/liste-achat-pdf";
import { LIBELLE_MODE_ACHAT, fmtJour, fmtQuantite } from "@/components/demarrage-projet/libelles";
import { formatCAD, formatDate } from "@/lib/utils";

export const dynamic = "force-dynamic";

/**
 * Module 16 — PDF de la liste d'achat d'un projet, une page par fournisseur (articles non annulés).
 *   ?vendorId=<id>  un seul fournisseur (« sans » = articles sans fournisseur)
 *   ?prix=1         ajoute prix estimés et montants (rôles des finances seulement ; ignoré sinon)
 */
export async function GET(request: Request, { params }: { params: { id: string } }) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  const refus = await refusFonction("demarrage_projet", request); // module 13 R6
  if (refus) return refus;
  const user = { id: session.user.id, role: session.user.role as Role };
  if (!can(user, "lire", "projets") || !(await projetVisible(user, params.id))) return NextResponse.json({ error: "Accès refusé" }, { status: 403 });

  const { db } = await prismaOrg();
  const projet = await db.project.findUnique({ where: { id: params.id }, select: { name: true, address: true, city: true } });
  if (!projet) return NextResponse.json({ error: "Introuvable" }, { status: 404 });

  const url = new URL(request.url);
  const filtre = url.searchParams.get("vendorId");
  const prix = url.searchParams.get("prix") === "1" && canEditFinance(user.role);

  const lignes = (await listeAchats({ projectId: params.id }))
    .filter((l) => l.statut !== "ANNULE")
    .filter((l) => !filtre || (filtre === "sans" ? !l.vendorId : l.vendorId === filtre))
    .sort((a, b) => (a.dateRequise ?? "9999").localeCompare(b.dateRequise ?? "9999") || a.ordre - b.ordre);
  if (!lignes.length) return NextResponse.json({ error: "Aucun article à imprimer pour ce choix." }, { status: 404 });

  const groupes = new Map<string, typeof lignes>();
  for (const l of lignes) {
    const k = l.vendorId ?? "";
    groupes.set(k, [...(groupes.get(k) ?? []), l]);
  }
  const fournisseurs = [...groupes.entries()]
    .map(([k, g]) => ({ k, nom: k ? g[0].fournisseur ?? "Fournisseur" : "Fournisseur à préciser", g }))
    .sort((a, b) => (a.k ? 0 : 1) - (b.k ? 0 : 1) || a.nom.localeCompare(b.nom, "fr"));

  const data: ListeAchatPdfData = {
    entreprise: await entreprisePdf(undefined, "soumission"),
    projet: projet.name,
    chantier: [projet.address, projet.city].filter(Boolean).join(", ") || null,
    imprimeLe: formatDate(new Date()),
    prix,
    fournisseurs: fournisseurs.map(({ nom, g }) => ({
      nom,
      lignes: g.map((l) => ({
        description: l.description,
        quantite: fmtQuantite(l.quantite),
        unite: l.unite,
        dateRequise: fmtJour(l.dateRequise),
        mode: LIBELLE_MODE_ACHAT[l.mode] ?? l.mode,
        note: l.note,
        prixUnitaire: prix && l.prixUnitaireEstime != null ? formatCAD(l.prixUnitaireEstime) : null,
        montant: prix && l.montantEstime != null ? formatCAD(l.montantEstime) : null,
      })),
      total: prix ? formatCAD(g.reduce((s, l) => s + (l.montantEstime ?? 0), 0)) : null,
    })),
  };

  const element = createElement(ListeAchatPdf, { data }) as unknown as Parameters<typeof renderToBuffer>[0];
  const buffer = await renderToBuffer(element);
  const nomFichier = `liste-achat-${projet.name}${fournisseurs.length === 1 ? `-${fournisseurs[0].nom}` : ""}`.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9-]+/g, "-").slice(0, 80);
  return new NextResponse(new Uint8Array(buffer), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${nomFichier}.pdf"`, "Cache-Control": "no-store" },
  });
}
