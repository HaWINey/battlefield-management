/* eslint-disable @next/next/no-img-element */
import Link from "next/link";
import { formatCAD } from "@/lib/utils";
import { TableauDonnees } from "@/components/ui/tableau-donnees";

export interface ProduitVue {
  id: string; sku: string; nomProduit: string; marque: string | null; categorie: string | null; url: string | null; imageUrl: string | null;
  prix: number | null; prixRegulier: number | null; enSpecial: boolean; uniteVente: string | null; source: string; recupereLe: string;
  fournisseur: string; fournisseurId: string;
}

const SOURCE: Record<string, string> = { WEB_PUBLIC: "prix détail en ligne", IMPORT_COMPTE_PRO: "liste de prix (compte pro)", LISTE_FOURNISSEUR: "liste de prix du fournisseur (PDF)", MANUEL: "saisi" };
const date = (iso: string) => new Intl.DateTimeFormat("fr-CA", { dateStyle: "medium", timeZone: "America/Toronto" }).format(new Date(iso));

/** Tableau de produits (catalogue et fiche fournisseur), sur le tableau commun (tri, recherche, export). */
export function TableauProduits({ produits, masquerFournisseur = false }: { produits: ProduitVue[]; masquerFournisseur?: boolean }) {
  return (
    <TableauDonnees
      data-tableau="produits"
      recherche="Filtrer ces produits…"
      exportCsv="produits"
      vide="Aucun produit."
      colonnes={[
        { cle: "image", titre: "", triable: false, cherchable: false, csv: false, masquerMobile: true, largeur: "w-12" },
        { cle: "produit", titre: "Produit" },
        ...(masquerFournisseur ? [] : [{ cle: "fournisseur", titre: "Fournisseur" }]),
        { cle: "categorie", titre: "Catégorie", secondaire: true },
        { cle: "prix", titre: "Prix", type: "montant" as const },
        { cle: "source", titre: "Source", secondaire: true },
      ]}
      lignes={produits.map((p) => ({
        id: p.id,
        cellules: {
          image: { v: null, aff: p.imageUrl ? <img src={`${p.imageUrl}?width=80&height=80`} alt="" width={40} height={40} className="h-10 w-10 rounded object-contain" loading="lazy" /> : null },
          produit: {
            v: `${p.nomProduit} ${p.marque ?? ""} ${p.sku}`.trim(),
            aff: (
              <>
                {p.url ? <a href={p.url} target="_blank" rel="noreferrer" className="font-medium hover:text-primary hover:underline">{p.nomProduit}</a> : <span className="font-medium">{p.nomProduit}</span>}
                <span className="block text-xs text-muted-foreground">{[p.marque, `# ${p.sku.replace(/^nom:/, "")}`, p.uniteVente].filter(Boolean).join(" · ")}</span>
              </>
            ),
          },
          fournisseur: { v: p.fournisseur, aff: <Link href={`/fournisseurs/${p.fournisseurId}`} className="hover:text-primary hover:underline">{p.fournisseur}</Link> },
          categorie: p.categorie,
          prix: {
            v: p.prix,
            aff: p.prix !== null ? (
              <>
                <span className={p.enSpecial ? "font-semibold text-success" : "font-medium"}>{formatCAD(p.prix)}</span>
                {p.enSpecial && p.prixRegulier !== null && <span className="block text-xs text-muted-foreground line-through">{formatCAD(p.prixRegulier)}</span>}
              </>
            ) : "—",
          },
          source: { v: SOURCE[p.source] ?? p.source, aff: <span className="text-xs text-muted-foreground">{SOURCE[p.source] ?? p.source}<span className="block">{date(p.recupereLe)}</span></span> },
        },
      }))}
    />
  );
}
