import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { prismaOrg } from "@/lib/organisation/db";
import { requireRole } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { OngletsPrix } from "@/components/prix/onglets-prix";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { TableauDonnees } from "@/components/ui/tableau-donnees";
import { EtatVide } from "@/components/ui/etat-vide";
import { Search, Store } from "lucide-react";
import { TYPES_FOURNISSEUR, libelleTypeFournisseur } from "@/lib/fournisseurs/types";
import { telephoneAffiche } from "@/lib/telephone-affiche";

export const dynamic = "force-dynamic";

const champ = "h-10 max-w-full rounded-md border border-input bg-background px-3 text-sm";

/** Fournisseurs de matériaux : fiches de la comptabilité + ceux trouvés par Google, avec leur catalogue. */
/** Lignes rendues d'un coup (vitesse, passe 2 : 500 lignes = 750 Ko de page) ; « Afficher plus » ajoute un lot. */
const PAR_LOT = 100;
const MAXIMUM = 500;

export default async function FournisseursPage({ searchParams }: { searchParams: { q?: string; type?: string; vue?: string; n?: string } }) {
  const { db } = await prismaOrg();
  await requireRole("ADMIN", "OFFICE");
  const q = (searchParams.q ?? "").trim();
  const type = TYPES_FOURNISSEUR.some((t) => t.cle === searchParams.type) ? searchParams.type! : "";
  const vue = ["catalogue", "nouveaux", "actuels"].includes(searchParams.vue ?? "") ? searchParams.vue! : "";
  const where: Prisma.VendorWhereInput = {
    ...(q ? { OR: [{ nom: { contains: q, mode: "insensitive" } }, { ville: { contains: q, mode: "insensitive" } }, { notes: { contains: q, mode: "insensitive" } }] } : {}),
    ...(type ? { typeFournisseur: type } : {}),
    ...(vue === "catalogue" ? { produits: { some: {} } } : {}),
    ...(vue === "nouveaux" ? { source: "GOOGLE" } : {}),
    // « Fournisseur actuel » = même règle que Ventes & partenaires (server/ventes.ts) : actif et pas trouvé par Google.
    ...(vue === "actuels" ? { actif: true, AND: [{ OR: [{ source: null }, { source: { not: "GOOGLE" } }] }] } : {}),
  };
  const n = Math.min(Math.max(Number(searchParams.n) || PAR_LOT, PAR_LOT), MAXIMUM);
  const [vendors, compte, total, trouves] = await Promise.all([
    db.vendor.findMany({
      where,
      orderBy: [{ actif: "desc" }, { nom: "asc" }],
      take: n,
      select: { id: true, nom: true, actif: true, source: true, typeFournisseur: true, ville: true, telephone: true, siteWeb: true },
    }),
    prisma.productListing.groupBy({ by: ["vendorId"], where: { actif: true }, _count: { _all: true } }),
    db.vendor.count(),
    db.vendor.count({ where }),
  ]);
  const accessibles = Math.min(trouves, MAXIMUM);
  const reste = accessibles - vendors.length;
  const produits = new Map(compte.map((c) => [c.vendorId, c._count._all]));
  const lien = (o: Record<string, string>) => `/fournisseurs?${new URLSearchParams({ ...(q ? { q } : {}), ...(type ? { type } : {}), ...(vue ? { vue } : {}), ...o }).toString()}`;

  return (
    <div className="space-y-4">
      <OngletsPrix actif="fournisseurs" />
      <PageHeader title="Fournisseurs de matériaux" description="Quincailleries, cours à bois, centres de pavé, distributeurs… avec leur catalogue et leurs prix.">
        <Button asChild size="sm" variant="outline"><Link href="/fournisseurs/fabricants">Fabricants d&apos;armoires</Link></Button>
      </PageHeader>

      <form className="flex flex-wrap gap-2" action="/fournisseurs">
        <input name="q" aria-label="Rechercher un fournisseur" defaultValue={q} placeholder="Rechercher (nom, ville, notes)" className={`${champ} min-w-[14rem] flex-1`} />
        <select name="type" aria-label="Type de fournisseur" defaultValue={type} className={champ}>
          <option value="">Tous les types</option>
          {TYPES_FOURNISSEUR.map((t) => <option key={t.cle} value={t.cle}>{t.libelle}</option>)}
        </select>
        <select name="vue" aria-label="Vue" defaultValue={vue} className={champ}>
          <option value="">Tous ({total})</option>
          <option value="actuels">Fournisseurs actuels</option>
          <option value="catalogue">Avec un catalogue</option>
          <option value="nouveaux">Trouvés par Google (pas encore utilisés)</option>
        </select>
        <Button type="submit">Filtrer</Button>
      </form>

      <p className="text-sm text-muted-foreground">
        {trouves} fournisseur{trouves > 1 ? "s" : ""}
        {reste > 0 || trouves > MAXIMUM ? ` · ${vendors.length} affichés` : ""}
        {trouves > MAXIMUM ? ` (${MAXIMUM} premiers au plus)` : ""}
      </p>
      <TableauDonnees
        data-tableau="fournisseurs"
        exportCsv="fournisseurs"
        vide={total === 0 ? (
          <EtatVide
            icone={<Store />}
            titre="Aucun fournisseur pour l'instant"
            phrase="Les fournisseurs s'ajoutent avec les factures de fournisseurs (comptabilité) et la recherche de prix des matériaux."
          />
        ) : (
          <EtatVide icone={<Search />} titre="Aucun fournisseur pour ces filtres" action={{ libelle: "Tout afficher", href: "/fournisseurs" }} />
        )}
        colonnes={[
          { cle: "nom", titre: "Nom" },
          { cle: "type", titre: "Type" },
          { cle: "ville", titre: "Ville" },
          { cle: "telephone", titre: "Téléphone", secondaire: true },
          { cle: "site", titre: "Site", secondaire: true, triable: false },
          { cle: "produits", titre: "Produits", type: "nombre" },
        ]}
        lignes={vendors.map((v) => ({
          id: v.id,
          href: `/fournisseurs/${v.id}`,
          ton: v.actif ? undefined : "attenue",
          cellules: {
            nom: { v: v.nom, aff: <>{v.nom}{v.source === "GOOGLE" && <Badge variant="success-doux" className="ml-2 font-normal">trouvé par Google</Badge>}</> },
            type: v.typeFournisseur ? libelleTypeFournisseur(v.typeFournisseur) : null,
            ville: v.ville,
            telephone: { v: v.telephone, aff: v.telephone ? <a href={`tel:${v.telephone}`} className="text-primary hover:underline">{telephoneAffiche(v.telephone)}</a> : "—" },
            site: { v: v.siteWeb, aff: v.siteWeb ? <a href={v.siteWeb} target="_blank" rel="noreferrer" className="text-primary hover:underline">site</a> : "—" },
            produits: { v: produits.get(v.id) ?? 0, aff: produits.get(v.id) ? <Link href={`/catalogue?f=${v.id}`} className="text-primary hover:underline">{produits.get(v.id)}</Link> : "—" },
          },
        }))}
      />
      {reste > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-2" data-afficher-plus>
          <Button asChild variant="outline" size="sm">
            <Link href={lien({ n: String(n + PAR_LOT) })} scroll={false} replace>Afficher plus ({Math.min(PAR_LOT, reste)} de plus)</Link>
          </Button>
          <Button asChild variant="ghost" size="sm">
            <Link href={lien({ n: String(MAXIMUM) })} scroll={false} replace>Tout afficher ({accessibles})</Link>
          </Button>
        </div>
      )}
    </div>
  );
}
