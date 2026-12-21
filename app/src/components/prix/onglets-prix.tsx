import Link from "next/link";
import { etatFonction } from "@/lib/acces/garde";
import type { CleFonction } from "@/lib/acces/fonctions";
import { cn } from "@/lib/utils";

const ONGLETS: { cle: "fournisseurs" | "catalogue" | "bibliotheque"; href: string; libelle: string; fonction: CleFonction }[] = [
  { cle: "fournisseurs", href: "/fournisseurs", libelle: "Fournisseurs", fonction: "demandes_prix_fournisseurs" },
  { cle: "catalogue", href: "/catalogue", libelle: "Catalogue", fonction: "scraping_produits_quincailleries" },
  { cle: "bibliotheque", href: "/estimations/bibliotheque", libelle: "Bibliothèque et prix", fonction: "estimateur_v2" },
];

/**
 * « Fournisseurs et prix » : onglets communs en tête de Fournisseurs, Catalogue et Bibliothèque de l'estimateur
 * (tout ce qui touche aux prix au même endroit, choix de l'admin du 2026-11-21). Chaque page garde SA garde d'accès :
 * un onglet dont la fonction est refusée à l'entreprise n'est pas montré.
 */
export async function OngletsPrix({ actif }: { actif: (typeof ONGLETS)[number]["cle"] }) {
  const etats = await Promise.all(ONGLETS.map((o) => etatFonction(o.fonction)));
  const visibles = ONGLETS.filter((o, i) => etats[i] !== "refuse" || o.cle === actif);
  return (
    <nav aria-label="Fournisseurs et prix" data-onglets-prix className="flex flex-wrap items-center gap-1 rounded-lg border bg-card p-1 text-sm">
      <span className="px-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Fournisseurs et prix</span>
      {visibles.map((o) => (
        <Link
          key={o.cle}
          href={o.href}
          aria-current={o.cle === actif ? "page" : undefined}
          className={cn("rounded-md px-3 py-1.5", o.cle === actif ? "bg-primary text-primary-foreground" : "hover:bg-muted")}
        >
          {o.libelle}
        </Link>
      ))}
    </nav>
  );
}
