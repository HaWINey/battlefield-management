import Link from "next/link";
import { BellRing, ChevronDown, Download, MessagesSquare, Plus, Send, Sparkles, Target } from "lucide-react";
import { prismaOrg } from "@/lib/organisation/db";
import { requireRole } from "@/lib/session";
import { formatDate, cn } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { chargerVentes, fichesVisibles } from "@/server/ventes";
import {
  ETAPES, TYPES_CONTACT, clesCompactes, filtrerContacts, resumer, trierContacts,
  type Etape, type FiltresContacts, type TypeContact,
} from "@/lib/ventes/contacts";
import { appelsPlacesDuMois, plafondPlacesMois } from "@/lib/places-quota";
import { adressePostaleManquante } from "@/lib/actions/partenaire-followup";
import type { ScrapeProgress } from "@/lib/scrapers/types";
import { ChercherGoogle } from "../referencement/chercher-google";
import { ImportCourtiers } from "../referencement/import-courtiers";
import { ReferrerForm } from "../referencement/referrer-form";
import { SousTraitantForm } from "../sous-traitants/soustraitant-form";
import { ScrapeButton } from "../admin/leads/scrape-button";
import { ImportWebLeads } from "../admin/leads/import-web-leads";
import { EnrichButton } from "../admin/leads/enrich-button";
import { ScrapeProgressBar } from "../admin/leads/scrape-progress";
import { ImporterButton } from "../admin/permis/importer-button";
import { ContactsListe } from "./contacts-liste";
import { APPARENCE } from "./apparence";
import { MarquerVu } from "@/components/pastilles";
import { getIdentite } from "@/lib/organisation/parametres";

export const metadata = { title: "Ventes & partenaires" };

const PAR_PAGE = 60;

const STATUT_CAMPAGNE: Record<string, string> = {
  BROUILLON: "Brouillon", PLANIFIEE: "Planifiée", EN_COURS: "En cours", RELANCE_PLANIFIEE: "Relance planifiée", TERMINEE: "Terminée",
};

/** Vue détaillée (ancienne page) d'une sorte de contact : filtres et outils avancés. */
const VUE_DETAILLEE: Record<TypeContact, { href: string; libelle: string }> = {
  partenaire: { href: "/referencement", libelle: "Vue détaillée des partenaires (suivi automatique, types)" },
  soustraitant: { href: "/sous-traitants", libelle: "Vue détaillée des sous-traitants (spécialités, tarifs)" },
  rbq: { href: "/admin/leads", libelle: "Vue détaillée RBQ (régions, catégories, conversion en sous-traitants)" },
  permis: { href: "/admin/permis", libelle: "Vue détaillée des permis (signal, arrondissement, période)" },
  fournisseur: { href: "/fournisseurs", libelle: "Vue détaillée des fournisseurs (types, catalogues, import de listes de prix)" },
};

export default async function VentesPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const user = await requireRole("ADMIN", "OFFICE");
  const admin = user.role === "SUPERADMIN" || user.role === "ADMIN";
  const maintenant = new Date();

  const types = TYPES_CONTACT.filter((t) => admin || !t.adminSeulement);
  const f: FiltresContacts = {
    q: searchParams.q ?? "",
    type: types.some((t) => t.cle === searchParams.type) ? (searchParams.type as TypeContact) : "",
    etape: ETAPES.some((e) => e.cle === searchParams.etape) ? (searchParams.etape as Etape) : "",
    vue: searchParams.vue === "relance" || searchParams.vue === "campagnable" ? searchParams.vue : "",
  };
  const n = Math.min(Math.max(Number(searchParams.n) || PAR_PAGE, PAR_PAGE), 5000);

  const [d, campagnes, dernierRun, aEnrichir, appelsMois] = await Promise.all([
    chargerVentes(user.role),
    (await prismaOrg()).db.campagne.findMany({
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { id: true, nom: true, statut: true, createdAt: true, destinataires: { select: { statut: true } } },
    }),
    admin ? (await prismaOrg()).db.scrapeRun.findFirst({ orderBy: { startedAt: "desc" } }) : Promise.resolve(null),
    admin ? (await prismaOrg()).db.leadEntreprise.count({ where: { status: "NEW" } }) : Promise.resolve(0),
    appelsPlacesDuMois(),
  ]);

  const resume = resumer(d.contacts, maintenant);
  const duType = resumer(filtrerContacts(d.contacts, { type: f.type, q: f.q }, maintenant), maintenant);
  const sansEtape = resumer(filtrerContacts(d.contacts, { ...f, etape: "" }, maintenant), maintenant);
  const filtres = trierContacts(filtrerContacts(d.contacts, f, maintenant), maintenant);
  const visibles = filtres.slice(0, n);
  const idsPartenaires = visibles.filter((c) => c.type === "partenaire").map((c) => c.id);
  const [reponses, fiches, identite] = await Promise.all([
    idsPartenaires.length
      ? (await prismaOrg()).db.referrerMessage
          .groupBy({ by: ["referrerId"], where: { sens: "ENTRANT", referrerId: { in: idsPartenaires } }, _count: { _all: true } })
          .then((g) => Object.fromEntries(g.map((x) => [x.referrerId, x._count._all])) as Record<string, number>)
      : Promise.resolve({} as Record<string, number>),
    fichesVisibles(visibles),
    getIdentite(),
  ]);
  const lien = (p: Partial<Record<"type" | "etape" | "vue", string>>) => {
    const u = new URLSearchParams();
    if (f.q) u.set("q", f.q);
    const type = "type" in p ? p.type : f.type;
    const etape = "etape" in p ? p.etape : f.etape;
    const vue = "vue" in p ? p.vue : f.vue;
    if (type) u.set("type", type);
    if (etape) u.set("etape", etape);
    if (vue) u.set("vue", vue);
    const s = u.toString();
    return s ? `/ventes?${s}` : "/ventes";
  };

  const tuiles = [
    { cle: "relance", libelle: "Relances dues", valeur: duType.relancesDues, icone: BellRing, href: lien({ vue: "relance", etape: "" }), actif: f.vue === "relance", alerte: duType.relancesDues > 0 },
    { cle: "discussion", libelle: "En discussion", valeur: duType.parEtape.discussion, icone: MessagesSquare, href: lien({ etape: "discussion", vue: "" }), actif: f.etape === "discussion" },
    { cle: "a_contacter", libelle: "À contacter", valeur: duType.parEtape.a_contacter, icone: Target, href: lien({ etape: "a_contacter", vue: "" }), actif: f.etape === "a_contacter" },
    { cle: "nouveaux", libelle: "Arrivés cette semaine", valeur: duType.nouveaux7j, icone: Sparkles, href: lien({ etape: "nouveau", vue: "" }), actif: f.etape === "nouveau" },
    { cle: "campagnable", libelle: "Courriels utilisables", valeur: duType.campagnables, icone: Send, href: lien({ vue: "campagnable", etape: "" }), actif: f.vue === "campagnable" },
  ];

  return (
    <div className="space-y-6">
      <MarquerVu cle="ventes" />
      <PageHeader
        title="Ventes & partenaires"
        description="Tous vos contacts d'affaires dans une seule liste. Choisissez un type pour ne voir que celui-là ; cochez des contacts pour agir sur plusieurs à la fois."
        className="mb-0"
      />

      {/* Ajouter des contacts : rangé par type (mêmes couleurs que la liste) */}
      <details className="group rounded-[24px] border bg-card/60" data-outils-ventes>
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-5 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
          <span className="inline-flex items-center gap-2"><Plus className="h-4 w-4" /> Ajouter des contacts</span>
          <span className="text-xs font-normal text-muted-foreground group-open:hidden">Nouveau, import, recherche Google, registre RBQ, permis</span>
          <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" />
        </summary>
        <div className="grid gap-3 border-t p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {types.map((t) => {
            const a = APPARENCE[t.cle];
            return (
              <div key={t.cle} className={cn("space-y-2 rounded-xl border border-l-4 bg-card p-3", a.bord)} data-outils-type={t.cle}>
                <p className="flex items-center gap-2 text-sm font-semibold">
                  <span className={cn("rounded-lg p-1.5", a.pastille)}><a.icone className="h-4 w-4" /></span>
                  {t.pluriel}
                </p>
                <div className="flex flex-wrap gap-2 [&_button]:h-8 [&_button]:px-3 [&_button]:text-xs">
                  {t.cle === "partenaire" && (
                    <>
                      <ReferrerForm types={d.typesPartenaires} />
                      <ChercherGoogle
                        types={d.typesPartenaires}
                        cleConfiguree={!!process.env.GOOGLE_PLACES_API_KEY?.trim()}
                        appelsMois={appelsMois}
                        plafondMois={plafondPlacesMois()}
                      />
                      <ImportCourtiers />
                      <Button asChild variant="outline">
                        <Link href="/referencement/statistiques">📊 Statistiques</Link>
                      </Button>
                    </>
                  )}
                  {t.cle === "soustraitant" && <SousTraitantForm specialites={d.specialites} />}
                  {t.cle === "fournisseur" && (
                    <>
                      <Button asChild variant="outline"><Link href="/fournisseurs">Liste des fournisseurs</Link></Button>
                      <Button asChild variant="outline"><Link href="/catalogue">Catalogue de matériaux</Link></Button>
                      <Button asChild variant="outline"><Link href="/estimations/bibliotheque">Bibliothèque et prix</Link></Button>
                    </>
                  )}
                  {t.cle === "rbq" && (
                    <>
                      <ScrapeButton />
                      <ImportWebLeads />
                      {aEnrichir > 0 && <EnrichButton restants={aEnrichir} />}
                    </>
                  )}
                  {t.cle === "permis" && (
                    <>
                      <ImporterButton />
                      <Button variant="outline" asChild>
                        <a href="/api/permis/export"><Download className="h-4 w-4" /> Publipostage (CSV)</a>
                      </Button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        {admin && dernierRun && (
          <div className="px-4 pb-4">
            <ScrapeProgressBar
              initial={{
                statut: dernierRun.statut,
                stats: (dernierRun.stats as unknown as ScrapeProgress) ?? null,
                startedAt: dernierRun.startedAt.toISOString(),
              }}
            />
          </div>
        )}
      </details>

      <ContactsListe
        boiteCourriel={identite.courriel}
        visibles={visibles}
        total={filtres.length}
        toutes={clesCompactes(filtres)}
        n={n}
        parPage={PAR_PAGE}
        filtres={{ q: f.q ?? "", type: f.type ?? "", etape: f.etape ?? "", vue: f.vue ?? "" }}
        types={types.map((t) => ({ cle: t.cle, libelle: t.pluriel, nombre: resume.parType[t.cle] }))}
        parEtape={sansEtape.parEtape}
        aFaire={
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5" data-resume-ventes aria-label="À faire">
        {tuiles.map((t) => (
          <Link key={t.cle} href={t.actif ? lien({ vue: "", etape: "" }) : t.href} data-tuile={t.cle}>
            <Card className={cn("h-full transition-colors hover:border-primary/40", t.actif && "border-primary ring-1 ring-primary/30")}>
              <CardContent className="flex items-start justify-between gap-2 p-4">
                <div>
                  <p className="text-xs text-muted-foreground">{t.libelle}</p>
                  <p className={cn("text-2xl font-bold tabular-nums", t.alerte && "text-primary")}>{t.valeur}</p>
                </div>
                <t.icone className="h-4 w-4 text-muted-foreground" />
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>
        }
        totalTous={d.contacts.length}
        partenaires={fiches.partenaires}
        sousTraitants={fiches.sousTraitants}
        typesPartenaires={d.typesPartenaires}
        admin={admin}
        adresseManquante={adressePostaleManquante()}
        vueDetaillee={f.type ? VUE_DETAILLEE[f.type] : null}
        reponses={reponses}
      />

      <Card data-campagnes-ventes>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-3">
          <CardTitle className="text-base">Campagnes courriel</CardTitle>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" asChild><Link href="/campagnes">Toutes</Link></Button>
            <Button size="sm" asChild><Link href="/campagnes/nouvelle"><Plus className="h-4 w-4" /> Nouvelle</Link></Button>
          </div>
        </CardHeader>
        <CardContent>
          {campagnes.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aucune campagne. Sélectionnez des contacts ci-dessus puis « Créer une campagne », ou partez de zéro.</p>
          ) : (
            <ul className="divide-y">
              {campagnes.map((c) => {
                const envoyes = c.destinataires.filter((x) => x.statut === "ENVOYE").length;
                return (
                  <li key={c.id}>
                    <Link href={`/campagnes/${c.id}`} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm hover:text-primary">
                      <span className="font-medium">{c.nom}</span>
                      <span className="text-xs text-muted-foreground">
                        {STATUT_CAMPAGNE[c.statut] ?? c.statut} · {envoyes}/{c.destinataires.length} envoyés · {formatDate(c.createdAt)}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
