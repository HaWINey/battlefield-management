import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { prismaOrg } from "@/lib/organisation/db";
import { requireRole } from "@/lib/session";
import type { ResultatEstimation } from "@/lib/estimate/types";
import { FormDemande } from "./formulaire";

export const dynamic = "force-dynamic";

/**
 * R53 — Composer une demande de prix : fournisseur, matériaux (préremplis depuis une estimation : quantités
 * d'achat de toutes ses options), adresse de livraison, date.
 */
export default async function DemandePrixPage({ searchParams }: { searchParams: { fournisseur?: string; estimation?: string; projet?: string } }) {
  const { db } = await prismaOrg();
  await requireRole("ADMIN", "OFFICE");
  const [fournisseurs, materiaux, estimation] = await Promise.all([
    db.vendor.findMany({ where: { actif: true, OR: [{ typeFournisseur: { not: null } }, { produits: { some: {} } }, { id: searchParams.fournisseur ?? "" }] }, select: { id: true, nom: true, courriel: true, typeFournisseur: true }, orderBy: { nom: "asc" } }),
    db.material.findMany({ where: { actif: true }, select: { id: true, code: true, nom: true, unite: true, categorie: true }, orderBy: [{ categorie: "asc" }, { nom: "asc" }] }),
    searchParams.estimation ? (await prismaOrg()).db.estimate.findUnique({ where: { id: searchParams.estimation }, select: { id: true, titre: true, adresse: true, resultat: true } }) : Promise.resolve(null),
  ]);
  // Quantités d'achat de l'estimation (toutes options ; un matériau présent dans plusieurs options : la plus grande).
  const prerempli: Record<string, number> = {};
  for (const o of (estimation?.resultat as unknown as ResultatEstimation | null)?.options ?? []) {
    for (const m of o.materiaux) {
      const mat = materiaux.find((x) => x.code === m.materialId);
      if (mat) prerempli[mat.id] = Math.max(prerempli[mat.id] ?? 0, m.quantiteAchat);
    }
  }
  // Liste d'achat d'un projet (articles À ACHETER reliés au catalogue, ex. ceux tirés de la 3D signée).
  const projet = searchParams.projet
    ? await db.project.findUnique({ where: { id: searchParams.projet }, select: { id: true, name: true, address: true, city: true, shoppingItems: { where: { statut: "A_ACHETER", materialId: { not: null } }, select: { materialId: true, quantite: true } } } })
    : null;
  for (const l of projet?.shoppingItems ?? []) if (l.materialId) prerempli[l.materialId] = (prerempli[l.materialId] ?? 0) + Number(l.quantite);
  return (
    <div className="space-y-4">
      <Link href="/fournisseurs" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Fournisseurs</Link>
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Demande de prix à un fournisseur</h1>
        <p className="text-sm text-muted-foreground">
          Courriel signé l'admin avec la liste ; le fournisseur répond par un lien (prix unitaires, livraison, sa soumission). Ses prix entrent directement
          dans l&apos;estimateur (rang « liste du fournisseur »).{estimation ? ` Quantités tirées de « ${estimation.titre} ».` : ""}{projet ? ` Quantités tirées de la liste d'achat de « ${projet.name} » (articles à acheter reliés au catalogue).` : ""}
        </p>
      </div>
      <FormDemande
        fournisseurs={fournisseurs} materiaux={materiaux} fournisseurInitial={searchParams.fournisseur ?? ""} prerempli={prerempli}
        estimateId={estimation?.id ?? null} adresseInitiale={estimation?.adresse ?? ([projet?.address, projet?.city].filter(Boolean).join(", ") || "")}
      />
    </div>
  );
}
