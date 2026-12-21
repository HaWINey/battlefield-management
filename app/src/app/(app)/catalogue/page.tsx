import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { prismaOrg } from "@/lib/organisation/db";
import { filtreCatalogueOrg } from "@/lib/catalogue/visibilite";
import { requireRole } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { OngletsPrix } from "@/components/prix/onglets-prix";
import { Button } from "@/components/ui/button";
import { TableauProduits, type ProduitVue } from "./tableau-produits";
import { ListeCherchable } from "@/components/ui/liste-cherchable";

export const dynamic = "force-dynamic";

const PAR_PAGE = 50;
const champ = "h-10 rounded-md border border-input bg-background px-3 text-sm";

/**
 * Catalogue de matériaux : produits des fournisseurs (prix détail en ligne, listes de prix des comptes
 * entrepreneurs). Recherche par mots (tous doivent être présents), fournisseur, catégorie, spéciaux, tri par prix.
 */
export default async function CataloguePage({ searchParams }: { searchParams: { q?: string; f?: string; cat?: string; special?: string; tri?: string; p?: string } }) {
  const { db, orgId } = await prismaOrg();
  await requireRole("ADMIN", "OFFICE");
  // L2A-43 : le catalogue commun (prix de compte pro de Exemple compris) n'est visible que de l'opératrice ; une autre
  // entreprise ne voit que les produits de SES fournisseurs.
  const visibles = filtreCatalogueOrg(orgId, (await db.vendor.findMany({ select: { id: true } })).map((v) => v.id));
  const q = (searchParams.q ?? "").trim();
  const page = Math.max(1, Number(searchParams.p) || 1);
  const mots = q.split(/\s+/).filter((m) => m.length >= 2).slice(0, 6);
  const where: Prisma.ProductListingWhereInput = {
    actif: true,
    ...(searchParams.f ? { vendorId: searchParams.f } : {}),
    ...(searchParams.cat ? { categorie: searchParams.cat } : {}),
    ...(searchParams.special === "1" ? { enSpecial: true } : {}),
    // Filtre de visibilité dans AND : le paramètre « f » (fournisseur) ne peut pas le remplacer.
    AND: [visibles, ...mots.map((m) => ({ OR: [{ nomProduit: { contains: m, mode: "insensitive" as const } }, { marque: { contains: m, mode: "insensitive" as const } }, { sku: { contains: m } }] }))],
  };
  const orderBy: Prisma.ProductListingOrderByWithRelationInput[] =
    searchParams.tri === "prix" ? [{ prix: "asc" }] : searchParams.tri === "prix-desc" ? [{ prix: "desc" }] : [{ categorie: "asc" }, { nomProduit: "asc" }];
  const [produits, total, fournisseurs, categories, totalCatalogue] = await Promise.all([
    prisma.productListing.findMany({ where, orderBy, skip: (page - 1) * PAR_PAGE, take: PAR_PAGE, include: { vendor: { select: { nom: true } } } }),
    prisma.productListing.count({ where }),
    db.vendor.findMany({ where: { produits: { some: {} } }, select: { id: true, nom: true }, orderBy: { nom: "asc" } }),
    prisma.productListing.groupBy({ by: ["categorie"], where: { actif: true, AND: [visibles, searchParams.f ? { vendorId: searchParams.f } : {}] }, _count: { _all: true }, orderBy: { categorie: "asc" } }),
    prisma.productListing.count({ where: { actif: true, ...visibles } }),
  ]);
  const vue: ProduitVue[] = produits.map((p) => ({
    id: p.id, sku: p.sku, nomProduit: p.nomProduit, marque: p.marque, categorie: p.categorie, url: p.url, imageUrl: p.imageUrl,
    prix: p.prix === null ? null : Number(p.prix), prixRegulier: p.prixRegulier === null ? null : Number(p.prixRegulier),
    enSpecial: p.enSpecial, uniteVente: p.uniteVente, source: p.source, recupereLe: p.recupereLe.toISOString(), fournisseur: p.vendor.nom, fournisseurId: p.vendorId,
  }));
  const pages = Math.max(1, Math.ceil(total / PAR_PAGE));
  const lien = (p: number) => `/catalogue?${new URLSearchParams(Object.entries({ ...searchParams, p: String(p) }).filter(([, v]) => v) as [string, string][]).toString()}`;

  return (
    <div className="space-y-4">
      <OngletsPrix actif="catalogue" />
      <PageHeader title="Catalogue de matériaux" description={`${totalCatalogue.toLocaleString("fr-CA")} produits de vos fournisseurs, avec leurs prix (avant taxes).`}>
      </PageHeader>
      <form className="flex flex-wrap gap-2" action="/catalogue">
        <input name="q" defaultValue={q} placeholder="Rechercher : gypse 1/2, vis à bois, ciment-colle…" className={`${champ} min-w-[16rem] flex-1`} />
        <ListeCherchable name="f" defaultValue={searchParams.f ?? ""} vide="Tous les fournisseurs" options={fournisseurs.map((f) => ({ valeur: f.id, libelle: f.nom }))} />
        <select name="cat" defaultValue={searchParams.cat ?? ""} className={`${champ} max-w-[16rem]`}>
          <option value="">Toutes les catégories</option>
          {categories.filter((c) => c.categorie).map((c) => <option key={c.categorie!} value={c.categorie!}>{c.categorie} ({c._count._all})</option>)}
        </select>
        <select name="tri" defaultValue={searchParams.tri ?? ""} className={champ}>
          <option value="">Tri : catégorie</option>
          <option value="prix">Prix croissant</option>
          <option value="prix-desc">Prix décroissant</option>
        </select>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="special" value="1" defaultChecked={searchParams.special === "1"} /> En spécial</label>
        <Button type="submit">Chercher</Button>
      </form>
      <p className="text-sm text-muted-foreground">{total.toLocaleString("fr-CA")} produit{total > 1 ? "s" : ""}{pages > 1 ? ` · page ${page} sur ${pages}` : ""}</p>
      <TableauProduits produits={vue} />
      {pages > 1 && (
        <div className="flex justify-center gap-2">
          {page > 1 && <Button asChild variant="outline"><Link href={lien(page - 1)}>← Précédente</Link></Button>}
          {page < pages && <Button asChild variant="outline"><Link href={lien(page + 1)}>Suivante →</Link></Button>}
        </div>
      )}
    </div>
  );
}
