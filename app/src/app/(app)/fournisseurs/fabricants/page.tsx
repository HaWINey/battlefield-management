import Link from "next/link";
import { requireRole } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { OngletsPrix } from "@/components/prix/onglets-prix";
import { Badge } from "@/components/ui/badge";
import { finisArmoiresEtRefs, lireCatalogue, listerFabricants } from "@/lib/fabricants/serveur";
import { BoutonInstaller, CatalogueEditable, FinisRefs } from "./editeur";

export const dynamic = "force-dynamic";

/**
 * Fabricants d'armoires (plan Milmonde) : fabricants branchés, revue de leur catalogue contre le spec book (colonne
 * « validé »), traduction des finis du configurateur en commande du fabricant.
 */
export default async function FabricantsPage({ searchParams }: { searchParams: { cle?: string; filtre?: string } }) {
  await requireRole("ADMIN", "OFFICE");
  const { branches, nonInstalles } = await listerFabricants();
  const cle = searchParams.cle ?? branches[0]?.cle;
  const cat = cle && branches.some((b) => b.cle === cle) ? await lireCatalogue(cle, { nonValides: searchParams.filtre === "a-valider" }) : null;
  const finis = cat ? await finisArmoiresEtRefs(cat.fabricant.cle) : [];
  const fab = branches.find((b) => b.cle === cle);

  return (
    <div className="space-y-6">
      <OngletsPrix actif="fournisseurs" />
      <PageHeader
        title="Fabricants d'armoires"
        description="Catalogue du fabricant, traduction des modules du configurateur en codes et demandes de soumission dans son format."
        stats={fab ? [{ label: "Modules", valeur: fab.modules }, { label: "Validés", valeur: fab.valides }, { label: "À valider", valeur: fab.modules - fab.valides, alerte: fab.modules - fab.valides > 0 }] : []}
      />

      <section className="flex flex-wrap items-center gap-3">
        {branches.map((b) => (
          <Link key={b.cle} href={`/fournisseurs/fabricants?cle=${b.cle}`} className={`rounded-md border px-3 py-2 text-sm ${b.cle === cle ? "border-primary bg-primary/10 font-medium" : "hover:bg-muted"}`}>
            {b.nom} <span className="text-muted-foreground">· {b.valides}/{b.modules} validés</span>
          </Link>
        ))}
        {nonInstalles.map((c) => <BoutonInstaller key={c} cle={c} />)}
        {fab && (
          <Link href={`/fournisseurs/${fab.vendor.id}`} className="text-sm underline underline-offset-2">Fiche fournisseur</Link>
        )}
      </section>

      {cat && (
        <>
          <section className="space-y-2 rounded-lg border bg-card p-4 text-sm">
            <p>
              Soumissions : <span className="font-medium">{cat.fabricant.courrielSoumission}</span> · livraison par défaut :{" "}
              <Badge variant="outline">{cat.fabricant.livraisonDefaut === "CHANTIER" ? "au chantier" : "chez Exemple"}</Badge>
            </p>
            <p className="text-muted-foreground">
              Les plages viennent d&apos;une extraction automatique du spec book : vérifier chaque ligne contre la page indiquée, corriger au besoin, puis
              la cocher « validée ». Une ligne non validée reste utilisable (avertissement seulement).
            </p>
          </section>

          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">Modules ({cat.modules.length})</h2>
              <div className="flex gap-2 text-sm">
                <Link href={`/fournisseurs/fabricants?cle=${cle}`} className={searchParams.filtre ? "underline" : "font-medium"}>Tous</Link>
                <Link href={`/fournisseurs/fabricants?cle=${cle}&filtre=a-valider`} className={searchParams.filtre ? "font-medium" : "underline"}>À valider</Link>
              </div>
            </div>
            <CatalogueEditable cle={cat.fabricant.cle} modules={cat.modules} />
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Accessoires ({cat.accessoires.length})</h2>
            <ul className="grid gap-1 text-sm sm:grid-cols-2">
              {cat.accessoires.map((a) => (
                <li key={a.code}><span className="font-mono font-medium">{a.code}</span> · {a.nom} <span className="text-muted-foreground">({a.famille}{a.pageSpecBook ? `, p. ${a.pageSpecBook}` : ""})</span></li>
              ))}
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-lg font-semibold">Finis d&apos;armoires → commande {cat.fabricant.nom}</h2>
            <p className="text-sm text-muted-foreground">Chaque fini offert au client doit dire au fabricant quel modèle de porte, quel matériau et quelle couleur commander. Sans traduction, la demande de soumission est bloquée.</p>
            <FinisRefs cleFabricant={cat.fabricant.cle} finis={finis} />
          </section>
        </>
      )}
    </div>
  );
}
