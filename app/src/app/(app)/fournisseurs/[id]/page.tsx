import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { prismaOrg } from "@/lib/organisation/db";
import { requireRole } from "@/lib/session";
import { libelleTypeFournisseur } from "@/lib/fournisseurs/types";
import { TableauProduits, type ProduitVue } from "../../catalogue/tableau-produits";
import { FicheFournisseurForm, ImportListe } from "./fiche-form";
import type { ArticleDemande, ReponseFournisseur } from "@/lib/fournisseurs/demande-prix";
import { formatCAD, formatDateQuebec } from "@/lib/utils";

export const dynamic = "force-dynamic";

/** Fiche d'un fournisseur : coordonnées, import de liste de prix, produits de son catalogue. */
export default async function FournisseurPage({ params }: { params: { id: string } }) {
  const { db } = await prismaOrg();
  await requireRole("ADMIN", "OFFICE");
  const v = await db.vendor.findUnique({ where: { id: params.id } });
  if (!v) notFound();
  const [produits, nb, nbFactures, demandes] = await Promise.all([
    prisma.productListing.findMany({ where: { vendorId: v.id, actif: true }, orderBy: [{ categorie: "asc" }, { nomProduit: "asc" }], take: 100 }),
    prisma.productListing.count({ where: { vendorId: v.id, actif: true } }),
    db.bill.count({ where: { vendorId: v.id } }),
    db.supplierPriceRequest.findMany({ where: { vendorId: v.id }, orderBy: { envoyeeLe: "desc" }, take: 20 }),
  ]);
  const nomsMat = new Map((await db.material.findMany({ where: { id: { in: demandes.flatMap((d) => (d.articles as unknown as ArticleDemande[]).map((a) => a.materialId)) } }, select: { id: true, nom: true, unite: true } })).map((m) => [m.id, m]));
  const vue: ProduitVue[] = produits.map((p) => ({
    id: p.id, sku: p.sku, nomProduit: p.nomProduit, marque: p.marque, categorie: p.categorie, url: p.url, imageUrl: p.imageUrl,
    prix: p.prix === null ? null : Number(p.prix), prixRegulier: p.prixRegulier === null ? null : Number(p.prixRegulier),
    enSpecial: p.enSpecial, uniteVente: p.uniteVente, source: p.source, recupereLe: p.recupereLe.toISOString(), fournisseur: v.nom, fournisseurId: v.id,
  }));
  return (
    <div className="space-y-6">
      <Link href="/fournisseurs" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Fournisseurs</Link>
      <section className="rounded-lg border bg-card p-5">
        <h1 className="text-xl font-bold tracking-tight">{v.nom}</h1>
        <p className="mb-4 text-sm text-muted-foreground">
          {libelleTypeFournisseur(v.typeFournisseur)}{v.ville ? ` · ${v.ville}` : ""} · {nbFactures} facture{nbFactures > 1 ? "s" : ""} en comptabilité
          {v.source === "GOOGLE" ? " · trouvé par Google" : ""}
        </p>
        <FicheFournisseurForm v={{ id: v.id, nom: v.nom, typeFournisseur: v.typeFournisseur, telephone: v.telephone, courriel: v.courriel, siteWeb: v.siteWeb, ville: v.ville, adresse: v.adresse, notes: v.notes, actif: v.actif }} />
      </section>
      <section className="space-y-3 rounded-lg border bg-card p-5" data-demandes-prix>
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-lg font-semibold">Demandes de prix ({demandes.length})</h2>
          <Link href={`/fournisseurs/demande-prix?fournisseur=${v.id}`} className="ml-auto rounded-md border px-3 py-1.5 text-sm hover:bg-muted">Nouvelle demande de prix</Link>
        </div>
        {demandes.length === 0 ? <p className="text-sm text-muted-foreground">Aucune demande envoyée. Les prix reçus entrent directement dans l&apos;estimateur.</p> : (
          <ul className="divide-y text-sm">
            {demandes.map((d) => {
              const r = d.reponse as unknown as ReponseFournisseur | null;
              const art = d.articles as unknown as ArticleDemande[];
              return (
                <li key={d.id} className="space-y-1 py-2">
                  <p>
                    <span className={d.statut === "REPONDUE" ? "font-medium text-success" : d.statut === "ANNULEE" ? "text-muted-foreground line-through" : "text-warning"}>
                      {d.statut === "REPONDUE" ? "Répondue" : d.statut === "ANNULEE" ? "Désabonné / annulée" : "En attente"}
                    </span>{" "}
                    · envoyée le {formatDateQuebec(d.envoyeeLe)} à {d.courriel} · {art.length} matériau{art.length > 1 ? "x" : ""}
                    {d.reponduLe ? ` · réponse le ${formatDateQuebec(d.reponduLe)}` : ""}
                  </p>
                  {r && (
                    <div className="rounded bg-muted/40 p-2 text-xs">
                      {Object.entries(r.prix).map(([id, p]) => <div key={id}>{nomsMat.get(id)?.nom ?? id} : <strong>{formatCAD(p.prix)}</strong> / {nomsMat.get(id)?.unite}{p.note ? ` (${p.note})` : ""}</div>)}
                      {(r.livraison.fraisFixe !== null || r.livraison.fraisParTonne !== null) && (
                        <div>Livraison : {r.livraison.fraisFixe !== null ? `${formatCAD(r.livraison.fraisFixe)}/voyage` : ""}{r.livraison.fraisParTonne !== null ? ` ${formatCAD(r.livraison.fraisParTonne)}/t` : ""}{r.livraison.capaciteTonnes ? ` · ${r.livraison.capaciteTonnes} t par voyage` : ""}{r.livraison.gratuitAuDela ? ` · gratuite dès ${formatCAD(r.livraison.gratuitAuDela)}` : ""}{r.livraison.delaiJours !== null ? ` · délai ${r.livraison.delaiJours} j` : ""}</div>
                      )}
                      {r.note && <div>Note : {r.note}</div>}
                      {r.contact && <div>Contact : {r.contact}</div>}
                    </div>
                  )}
                  {d.fichier && <a href={`/api/files-raw/${encodeURIComponent(d.fichier)}`} target="_blank" rel="noreferrer" className="text-xs text-primary hover:underline">Soumission jointe : {d.fichierNom ?? d.fichier}</a>}
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <section className="space-y-3 rounded-lg border bg-card p-5">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-lg font-semibold">Catalogue ({nb} produit{nb > 1 ? "s" : ""})</h2>
          <div className="ml-auto flex flex-wrap gap-2">
            <ImportListe id={v.id} />
            {nb > 100 && <Link href={`/catalogue?f=${v.id}`} className="rounded-md border px-3 py-2 text-sm hover:bg-muted">Voir les {nb} produits</Link>}
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Liste de prix exportée de votre compte entrepreneur (CSV ou Excel) : il faut au moins une colonne Description et une colonne Prix ; le code produit, l&apos;unité, la marque et la catégorie sont lus s&apos;ils sont là.
        </p>
        <TableauProduits produits={vue} masquerFournisseur />
      </section>
    </div>
  );
}
