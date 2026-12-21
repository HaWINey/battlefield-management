import Link from "next/link";
import { Suspense } from "react";
import {
  ArrowRight,
  BotMessageSquare,
  Share2,
  BadgeCheck,
  DollarSign,
  FileText,
  Megaphone,
  MousePointerClick,
  Receipt,
  Target,
  Wallet,
  Globe,
  BarChart3,
} from "lucide-react";
import { requireRole } from "@/lib/session";
import { getCompanyKpis, formatMinutes } from "@/lib/kpi";
import { PERIODES, ecart, lirePeriode, taux, type LigneEntonnoir } from "@/lib/marketing/entonnoir";
import { formatDuree } from "@/lib/site-stats";
import { tableauMarketing } from "@/server/marketing-analyse";
import { PageHeader } from "@/components/page-header";
import { getIdentite } from "@/lib/organisation/parametres";
import { ReseauxSociaux, ReseauxSociauxChargement, TotauxPublicite, TotauxPubliciteChargement } from "./reseaux";
import { CampagnesPub, CampagnesPubChargement } from "./campagnes";
import { lienDetail } from "./campagnes-ui";
import { ResumeReferencement } from "./resume-referencement";
import { ResumeInfolettre } from "./resume-infolettre";
import { Card, CardContent } from "@/components/ui/card";
import { TableauDonnees } from "@/components/ui/tableau-donnees";
import { cn, formatCAD } from "@/lib/utils";

export const dynamic = "force-dynamic";

const nb = (n: number) => new Intl.NumberFormat("fr-CA").format(n);
const pct = (v: number | null) => (v === null ? "—" : `${String(v).replace(".", ",")} %`);
const argent = (v: number | null) => (v === null ? "—" : formatCAD(v));
const libellePeriode = (j: number) => (j === 365 ? "12 mois" : `${j} jours`);
const NOMS_PAGES: Record<string, string> = {
  "/": "Accueil",
  "/renovation-cuisine-quebec": "Cuisine",
  "/renovation-salle-de-bain-quebec": "Salle de bain",
  "/terrassement-quebec": "Terrassement",
};

export default async function MarketingAnalysePage({ searchParams }: { searchParams?: { p?: string } }) {
  await requireRole("ADMIN", "OFFICE");
  const jours = lirePeriode(searchParams?.p);
  const [d, k, identite] = await Promise.all([tableauMarketing(jours), getCompanyKpis(), getIdentite()]);
  const t = d.entonnoir.total;
  const p = d.precedent;

  return (
    <div>
      <PageHeader
        title="Marketing & analyse"
        description="De la publicité au contrat signé : ce que chaque source rapporte, sur une seule page."
      >
        <div className="flex gap-1 rounded-lg border bg-background p-1" data-periodes>
          {PERIODES.map((n) => (
            <Link
              key={n}
              href={`/marketing-analyse?p=${n}`}
              className={cn(
                "rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors sm:px-3",
                n === jours ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted",
              )}
            >
              {n === 365 ? "12 mois" : `${n} j`}
            </Link>
          ))}
        </div>
      </PageHeader>

      <div className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-2" data-raccourcis-apps>
        <Link href="/publier" className="group flex items-center gap-3 rounded-xl border bg-card p-4 shadow-sm transition-colors hover:border-primary/40">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><Share2 className="h-5 w-5" /></span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">Publier sur les réseaux</span>
            <span className="block truncate text-sm text-muted-foreground">Facebook · Instagram · TikTok · LinkedIn — publier et planifier</span>
          </span>
          <ArrowRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
        </Link>
        <Link href="/publier?vue=chatbot" className="group flex items-center gap-3 rounded-xl border bg-card p-4 shadow-sm transition-colors hover:border-primary/40">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><BotMessageSquare className="h-5 w-5" /></span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">Chatbot</span>
            <span className="block truncate text-sm text-muted-foreground">Messenger · Instagram — réponses automatiques</span>
          </span>
          <ArrowRight className="h-4 w-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
        </Link>
      </div>

      <div className="space-y-8">
        <section data-kpis>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
            Les {libellePeriode(jours)}
            <span className="ml-2 font-normal normal-case tracking-normal">(comparé aux {libellePeriode(jours)} précédents)</span>
          </h2>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            <Kpi icon={<Megaphone className="h-4 w-4" />} label="Dépense pub" value={d.pub.aDesDonnees ? formatCAD(t.depense) : "—"} delta={ecart(t.depense, p.depense)} hint={d.pub.aDesDonnees ? "Meta + Google Ads, leads achetés, commissions porte-à-porte" : "aucune donnée pub synchronisée"} />
            <Kpi icon={<MousePointerClick className="h-4 w-4" />} label="Visites du site" value={nb(t.visites)} delta={ecart(t.visites, p.visites)} hint={identite.site ?? undefined} />
            <Kpi icon={<Target className="h-4 w-4" />} label="Demandes" value={nb(t.demandes)} delta={ecart(t.demandes, p.demandes)} hint="leads entrants (hors prospection)" />
            <Kpi icon={<FileText className="h-4 w-4" />} label="Soumissions envoyées" value={nb(t.soumissions)} delta={ecart(t.soumissions, p.soumissions)} hint={`${pct(t.soumissionPct)} des demandes`} />
            <Kpi icon={<BadgeCheck className="h-4 w-4" />} label="Contrats signés" value={nb(t.contrats)} delta={ecart(t.contrats, p.contrats)} hint={`${pct(t.signaturePct)} des soumissions`} />
            <Kpi icon={<DollarSign className="h-4 w-4" />} label="Valeur signée (HT)" value={formatCAD(t.valeurSignee)} delta={ecart(t.valeurSignee, p.valeurSignee)} hint="soumissions acceptées de ces demandes" />
            <Kpi icon={<Wallet className="h-4 w-4" />} label="Coût par lead" value={argent(t.coutParDemande)} delta={null} hint={t.coutParContrat !== null ? `${formatCAD(t.coutParContrat)} par contrat` : "dépense ÷ leads des sources payantes"} />
            <Kpi icon={<Receipt className="h-4 w-4" />} label="Revenus comptabilisés" value={formatCAD(d.revenu)} delta={ecart(d.revenu, d.revenuPrec)} hint="journal comptable, toutes sources" />
          </div>
        </section>

        <section id="campagnes" data-section-campagnes className="scroll-mt-4">
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
            Publicité
            <span className="ml-2 font-normal normal-case tracking-normal">· Meta + Google Ads, {libellePeriode(jours)} : totaux puis chaque campagne</span>
          </h2>
          <div className="space-y-4">
            <Suspense key={`t${jours}`} fallback={<TotauxPubliciteChargement />}>
              <TotauxPublicite jours={jours} />
            </Suspense>
            <Suspense key={`c${jours}`} fallback={<CampagnesPubChargement />}>
              <CampagnesPub jours={jours} />
            </Suspense>
          </div>
        </section>

        <section data-reseaux>
          <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
            Réseaux sociaux
            <span className="ml-2 font-normal normal-case tracking-normal">· {libellePeriode(jours)}, comparé à la période précédente quand le réseau garde l&apos;historique</span>
          </h2>
          <Suspense key={jours} fallback={<ReseauxSociauxChargement />}>
            <ReseauxSociaux jours={jours} />
          </Suspense>
        </section>

        <Bloc titre="Entonnoir" note="demandes reçues pendant la période, suivies jusqu'à la signature">
          <Entonnoir t={t} aPub={d.pub.aDesDonnees} />
          <p className="mt-4 text-xs text-muted-foreground">
            Une demande récente a pu ne pas encore recevoir de soumission : les derniers jours paraissent toujours moins bons.
            {d.exclusProspection > 0 &&
              ` ${d.exclusProspection} prospect(s) créé(s) par la prospection (permis, RBQ) ne sont pas comptés comme demandes.`}
          </p>
        </Bloc>

        <Bloc titre="Par source" note="une demande = une seule source ; ce qui ne se relie pas reste « non attribué »">
          {d.entonnoir.lignes.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">Aucune visite, dépense ni demande sur cette période.</p>
          ) : (
            <>
              <TableSources lignes={d.entonnoir.lignes} total={t} />
              <div className="space-y-3 md:hidden" data-sources-mobile>
                {d.entonnoir.lignes.map((l) => (
                  <FicheSource key={l.source} l={l} />
                ))}
              </div>
            </>
          )}
        </Bloc>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <Resume titre="Publicité" icon={<Megaphone className="h-4 w-4" />} href="/marketing" lien="Campagnes, contenu, connexions">
            {d.pub.aDesDonnees ? (
              <ul className="space-y-1.5 text-sm">
                {d.pub.campagnes.slice(0, 4).map((c) => (
                  <li key={`${c.plateforme}|${c.id}`} className="flex justify-between gap-3">
                    <Link href={lienDetail(c.plateforme, c.id, jours)} className="min-w-0 truncate hover:underline">
                      <span className="text-xs text-muted-foreground">{c.plateforme === "META" ? "Meta" : "Google"} · </span>
                      {c.nom}
                    </Link>
                    <span className="shrink-0 tabular-nums">{formatCAD(c.depense)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground" data-aucune-pub>
                Aucune donnée pub synchronisée{d.pub.derniereSync ? " sur cette période" : ""}. Connectez Meta / Google Ads ou lancez une
                synchronisation depuis la page Marketing.
              </p>
            )}
            <p className="mt-3 text-xs text-muted-foreground">
              Contenu : {d.contenu.IDEE ?? 0} idée(s), {d.contenu.PLANIFIE ?? 0} planifié(s), {d.contenu.PUBLIE ?? 0} publié(s)
            </p>
          </Resume>

          <Resume titre="Site web" icon={<Globe className="h-4 w-4" />} href={`/site-web?j=${Math.min(jours, 90)}`} lien="Pages, sources, parcours">
            {d.site.totaux.visites === 0 ? (
              <p className="text-sm text-muted-foreground">Aucune visite enregistrée sur cette période.</p>
            ) : (
              <>
                <p className="mb-2 text-xs text-muted-foreground">
                  {nb(d.site.totaux.visiteurs)} visiteurs · {formatDuree(d.site.totaux.dureeMoyMs)} par visite · {pct(d.site.totaux.conversionPct)} de conversion
                </p>
                <ul className="space-y-1.5 text-sm">
                  {d.site.pages.map((pg) => (
                    <li key={pg.chemin} className="flex justify-between gap-3">
                      <span className="min-w-0 truncate">{NOMS_PAGES[pg.chemin] ?? pg.chemin}</span>
                      <span className="shrink-0 tabular-nums text-muted-foreground">{nb(pg.vues)} vues</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Resume>

          <Resume titre="Analytique" icon={<BarChart3 className="h-4 w-4" />} href="/analytique" lien="Tous les indicateurs + analyste IA">
            <dl className="space-y-1.5 text-sm">
              <Ligne nom="Premier contact des leads (médiane, 30 j)" val={formatMinutes(k.leads.tempsPremiereReponseMin)} />
              <Ligne nom="Taux d'acceptation des soumissions (90 j)" val={pct(k.ventes.tauxAcceptationPct)} />
              <Ligne nom="Soumissions en attente (valeur)" val={formatCAD(k.ventes.valeurPipeline)} />
              <Ligne nom="Rendez-vous à venir" val={nb(k.leads.rdvAVenir)} />
            </dl>
          </Resume>
        </div>

        <Suspense fallback={<p className="text-sm text-muted-foreground">Chargement du résumé du référencement…</p>}>
          <ResumeReferencement />
        </Suspense>

        <Suspense fallback={<p className="text-sm text-muted-foreground">Chargement du résumé de l&apos;infolettre…</p>}>
          <ResumeInfolettre />
        </Suspense>
      </div>
    </div>
  );
}

function Kpi({ icon, label, value, hint, delta }: { icon: React.ReactNode; label: string; value: string; hint?: string; delta: number | null }) {
  return (
    <Card>
      <CardContent className="p-4 sm:p-6">
        <div className="mb-1 flex items-center gap-2 text-xs text-muted-foreground">
          <span className="text-primary/70">{icon}</span>
          {label}
        </div>
        <div className="flex flex-wrap items-baseline gap-x-2">
          <p className="text-xl font-bold tabular-nums sm:text-2xl">{value}</p>
          {delta !== null && (
            <span className={cn("text-xs font-medium tabular-nums", delta > 0 ? "text-success" : delta < 0 ? "text-destructive" : "text-muted-foreground")}>
              {delta > 0 ? "+" : ""}
              {delta} %
            </span>
          )}
        </div>
        {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}

function Bloc({ titre, note, children }: { titre: string; note?: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
        {titre}
        {note && <span className="ml-2 font-normal normal-case tracking-normal">· {note}</span>}
      </h2>
      <Card>
        <CardContent className="pt-6">{children}</CardContent>
      </Card>
    </section>
  );
}

function Entonnoir({ t, aPub }: { t: LigneEntonnoir; aPub: boolean }) {
  const etapes = [
    { nom: "Dépense pub", val: aPub ? formatCAD(t.depense) : "—", n: null as number | null },
    { nom: "Visites", val: nb(t.visites), n: t.visites },
    { nom: "Demandes", val: nb(t.demandes), n: t.demandes },
    { nom: "Soumissions", val: nb(t.soumissions), n: t.soumissions },
    { nom: "Contrats", val: nb(t.contrats), n: t.contrats },
    { nom: "Valeur signée", val: formatCAD(t.valeurSignee), n: null },
  ];
  const passages = [
    aPub && t.depense > 0 && t.visites > 0 ? `${formatCAD(Math.round((t.depense / t.visites) * 100) / 100)} / visite` : null,
    t.conversionVisitePct !== null ? `${pct(t.conversionVisitePct)} via le site` : null,
    pct(t.soumissionPct),
    pct(t.signaturePct),
    t.contrats > 0 ? `${formatCAD(Math.round(t.valeurSignee / t.contrats))} / contrat` : null,
  ];
  const max = Math.max(1, t.visites, t.demandes);
  return (
    <ol className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6" data-entonnoir>
      {etapes.map((e, i) => (
        <li key={e.nom} className="rounded-lg border bg-background/60 p-3">
          <p className="text-xs text-muted-foreground">{e.nom}</p>
          <p className="text-lg font-bold tabular-nums">{e.val}</p>
          {e.n !== null && (
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(e.n > 0 ? 3 : 0, (e.n / max) * 100)}%` }} />
            </div>
          )}
          {i > 0 && passages[i - 1] && (
            <p className="mt-1.5 flex items-center gap-1 text-xs text-muted-foreground">
              <ArrowRight className="h-3 w-3 shrink-0" />
              {passages[i - 1]}
            </p>
          )}
        </li>
      ))}
    </ol>
  );
}

/** Cellules d'une source (valeurs brutes ; 0 de dépense, visites ou valeur signée = vide, affiché « — »). */
function cellulesSource(l: LigneEntonnoir) {
  return {
    depense: l.depense > 0 ? l.depense : null,
    visites: l.visites || null,
    demandes: l.demandes,
    conversion: l.conversionVisitePct,
    soumissions: l.soumissions,
    contrats: l.contrats,
    valeurSignee: l.valeurSignee || null,
    coutParDemande: l.coutParDemande,
    coutParContrat: l.coutParContrat,
    retour: l.retour,
  };
}

function TableSources({ lignes, total }: { lignes: LigneEntonnoir[]; total: LigneEntonnoir }) {
  return (
    <div className="hidden md:block" data-sources>
      {/* Téléphone : les fiches de FicheSource prennent le relais (data-sources-mobile). */}
      <TableauDonnees
        data-tableau="sources"
        mobile="defilement"
        exportCsv="marketing-par-source"
        colonnes={[
          { cle: "source", titre: "Source" },
          { cle: "depense", titre: "Dépense", type: "montant" },
          { cle: "visites", titre: "Visites", type: "nombre" },
          { cle: "demandes", titre: "Demandes", type: "nombre" },
          { cle: "conversion", titre: "Visite → demande", type: "pourcent" },
          { cle: "soumissions", titre: "Soumissions", type: "nombre" },
          { cle: "contrats", titre: "Contrats", type: "nombre" },
          { cle: "valeurSignee", titre: "Valeur signée", type: "montant" },
          { cle: "coutParDemande", titre: "Coût / demande", type: "montant" },
          { cle: "coutParContrat", titre: "Coût / contrat", type: "montant" },
          { cle: "retour", titre: "Retour", type: "nombre", suffixe: "×" },
        ]}
        lignes={lignes.map((l) => ({
          id: l.source,
          cellules: {
            source: { v: l.source, aff: <span className={cn(l.source === "Non attribué" && "text-muted-foreground")}>{l.source}</span> },
            ...cellulesSource(l),
          },
        }))}
        // Ligne de total calculée par le serveur (les taux et coûts ne s'additionnent pas).
        totaux={{ source: "Total", ...cellulesSource(total) }}
      />
    </div>
  );
}

function FicheSource({ l }: { l: LigneEntonnoir }) {
  return (
    <div className="rounded-lg border p-3">
      <p className={cn("mb-2 font-medium", l.source === "Non attribué" && "text-muted-foreground")}>{l.source}</p>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
        {l.depense > 0 && <Ligne nom="Dépense" val={formatCAD(l.depense)} />}
        {l.visites > 0 && <Ligne nom="Visites" val={nb(l.visites)} />}
        <Ligne nom="Demandes" val={nb(l.demandes)} />
        <Ligne nom="Soumissions" val={nb(l.soumissions)} />
        <Ligne nom="Contrats" val={nb(l.contrats)} />
        {l.valeurSignee > 0 && <Ligne nom="Valeur signée" val={formatCAD(l.valeurSignee)} />}
        {l.coutParDemande !== null && <Ligne nom="Coût / demande" val={formatCAD(l.coutParDemande)} />}
        {l.coutParContrat !== null && <Ligne nom="Coût / contrat" val={formatCAD(l.coutParContrat)} />}
        {l.conversionVisitePct !== null && <Ligne nom="Visite → demande" val={pct(l.conversionVisitePct)} />}
        {l.demandes > 0 && <Ligne nom="Demande → soumission" val={pct(taux(l.soumissions, l.demandes))} />}
      </dl>
    </div>
  );
}

function Ligne({ nom, val }: { nom: string; val: string }) {
  return (
    <div className="flex justify-between gap-2">
      <dt className="text-muted-foreground">{nom}</dt>
      <dd className="tabular-nums">{val}</dd>
    </div>
  );
}

function Resume({ titre, icon, href, lien, children }: { titre: string; icon: React.ReactNode; href: string; lien: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
        <span className="text-primary/70">{icon}</span>
        {titre}
      </h2>
      <Card className="flex h-[calc(100%-2rem)] flex-col">
        <CardContent className="flex flex-1 flex-col pt-6">
          <div className="flex-1">{children}</div>
          <Link href={href} className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline" data-detail={href}>
            Voir le détail — {lien}
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </CardContent>
      </Card>
    </section>
  );
}
