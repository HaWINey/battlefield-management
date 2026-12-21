import { CheckCircle2, CircleOff, MousePointerClick, Target, Wallet } from "lucide-react";
import Link from "next/link";
import { prismaOrg } from "@/lib/organisation/db";
import { requireRole } from "@/lib/session";
import { formatCAD, formatDateTime } from "@/lib/utils";
import { getAdTokens, type GoogleAdsTokens, type MetaTokens } from "@/lib/marketing/tokens";
import { etatMetaSystemeEnCache, metaConfigured } from "@/lib/marketing/meta-ads";
import { getOrgId } from "@/lib/organisation/contexte";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import { integrationDe } from "@/lib/organisation/integrations";
import { googleAdsConfigured } from "@/lib/marketing/google-ads";
import { coutParEtape, periodeQuebec } from "@/lib/marketing/cout-par-lead";
import { jourCivil } from "@/lib/marketing/performance-pubs";
import { getBrandProfile } from "@/lib/marketing/brand";
import { PageHeader } from "@/components/page-header";
import { BandeauSynchroPubs } from "@/components/marketing/bandeau-synchro-pubs";
import { getIdentite } from "@/lib/organisation/parametres";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { MarketingIaPanel } from "./ia-panel";
import { ContentBoard, type ContentPostRow } from "./content-board";
import { BrandForm } from "./brand-form";
import { SyncButton } from "./sync-button";

export const dynamic = "force-dynamic";

export default async function MarketingPage({
  searchParams,
}: {
  searchParams?: { success?: string; error?: string };
}) {
  await requireRole("ADMIN", "OFFICE");

  // 30 jours civils de Québec (L2A-36) : mêmes bornes que /marketing-analyse et /pubs.
  const periode30 = periodeQuebec(30);
  const d30 = jourCivil(periode30.debut);
  const { nom } = await getIdentite();
  // Coût par lead UNIQUE (lib/marketing/cout-par-lead.ts) : dépense ÷ leads CRM des sources payantes.
  const unifie = await coutParEtape(periode30);
  const [insights, posts, projets, brand, metaTokens, googleTokens, metaSysteme] = await Promise.all([
    (await prismaOrg()).db.adInsight.findMany({
      where: { date: { gte: d30 } },
      select: { platform: true, campaignId: true, campaignName: true, spend: true, impressions: true, clicks: true, leads: true, syncedAt: true },
    }),
    (await prismaOrg()).db.contentPost.findMany({
      orderBy: [{ datePrevue: "asc" }, { createdAt: "desc" }],
      include: { project: { select: { name: true } } },
      take: 100,
    }),
    (await prismaOrg()).db.project.findMany({
      where: { status: { in: ["EN_COURS", "TERMINE"] } },
      orderBy: { updatedAt: "desc" },
      select: { id: true, name: true },
      take: 30,
    }),
    getBrandProfile(),
    getAdTokens<MetaTokens>("meta"),
    getAdTokens<GoogleAdsTokens>("googleads"),
    // Compte Meta « système » = celui de l'opératrice (.env) : jamais montré à une autre entreprise.
    (async () => { const org = await getOrgId(); return org === ORG_OPERATEUR_ID ? etatMetaSystemeEnCache(org).catch(() => null) : null; })(),
  ]);

  // Agrégats 30 jours par campagne.
  const parCampagne = new Map<
    string,
    { plateforme: string; campagne: string; depense: number; impressions: number; clics: number; leads: number }
  >();
  for (const i of insights) {
    const k = `${i.platform}:${i.campaignId}`;
    const agg = parCampagne.get(k) ?? {
      plateforme: i.platform,
      campagne: i.campaignName,
      depense: 0,
      impressions: 0,
      clics: 0,
      leads: 0,
    };
    agg.depense += Number(i.spend);
    agg.impressions += i.impressions;
    agg.clics += i.clicks;
    agg.leads += i.leads;
    parCampagne.set(k, agg);
  }
  const campagnes = [...parCampagne.values()].sort((a, b) => b.depense - a.depense);
  const totalDepense = campagnes.reduce((s, c) => s + c.depense, 0);
  const totalClics = campagnes.reduce((s, c) => s + c.clics, 0);
  const totalLeads = campagnes.reduce((s, c) => s + c.leads, 0);
  const cpl = unifie.coutParLead;
  const derniereSync = insights.reduce<Date | null>(
    (max, i) => (max === null || i.syncedAt > max ? i.syncedAt : max),
    null,
  );

  const postRows: ContentPostRow[] = posts.map((p) => ({
    id: p.id,
    titre: p.titre,
    plateforme: p.plateforme,
    statut: p.statut,
    datePrevue: p.datePrevue?.toISOString().slice(0, 10) ?? null,
    contenu: p.contenu,
    hashtags: p.hashtags,
    projectName: p.project?.name ?? null,
  }));

  // Opératrice : jeton système permanent (META_SYSTEM_USER_TOKEN) = connecté, même sans clic « Connecter Meta ».
  // Autre entreprise : liaisons ACTIVE par accès partenaire (Réglages → Intégrations), jamais les comptes de .env.
  const orgId = await getOrgId();
  const operatrice = orgId === ORG_OPERATEUR_ID;
  const [metaPartenaire, googlePartenaire] = operatrice ? [null, null] : await Promise.all([integrationDe(orgId, "meta"), integrationDe(orgId, "google_ads")]);
  const metaConnecte = operatrice ? Boolean(metaTokens) || Boolean(metaSysteme && !metaSysteme.erreur) : Boolean(metaPartenaire?.adAccountId);
  const googleConnecte = operatrice ? Boolean(googleTokens) : Boolean(googlePartenaire?.customerId);
  const aucuneConnexion = !metaConnecte && !googleConnecte;

  const kpis = [
    { label: "Dépense 30 j", value: formatCAD(totalDepense), icon: Wallet },
    { label: "Clics 30 j", value: totalClics.toLocaleString("fr-CA"), icon: MousePointerClick },
    { label: "Leads déclarés par Meta / Google 30 j", value: totalLeads.toLocaleString("fr-CA"), icon: Target },
    { label: `Coût par lead (${unifie.leads} leads CRM)`, value: cpl !== null ? formatCAD(cpl) : "—", icon: Target },
  ];

  return (
    <div>
      <PageHeader
        title="Marketing"
        description={
          derniereSync
            ? `Dernière synchronisation : ${formatDateTime(derniereSync)}`
            : `Publicité, contenu et marque — ${nom}`
        }
      >
        <SyncButton disabled={aucuneConnexion} />
      </PageHeader>

      <BandeauSynchroPubs className="mb-4" />

      {searchParams?.success && (
        <div className="mb-4 rounded-lg border border-primary/30 bg-primary/5 px-4 py-3 text-sm">
          Compte {searchParams.success === "meta" ? "Meta" : "Google Ads"} connecté avec succès.
        </div>
      )}
      {searchParams?.error && (
        <div className="mb-4 rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          {searchParams.error}
        </div>
      )}

      <Tabs defaultValue="performance" className="space-y-6">
        <TabsList>
          <TabsTrigger value="performance">Performance</TabsTrigger>
          <TabsTrigger value="ia">Assistants IA</TabsTrigger>
          <TabsTrigger value="contenu">Contenu</TabsTrigger>
          <TabsTrigger value="marque">Marque</TabsTrigger>
          <TabsTrigger value="connexions">Connexions</TabsTrigger>
        </TabsList>

        <TabsContent value="performance" className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {kpis.map(({ label, value, icon: Icon }) => (
              <Card key={label}>
                <CardContent className="flex items-center gap-3 pt-6">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10">
                    <Icon className="h-5 w-5 text-primary" />
                  </span>
                  <div>
                    <p className="text-xs text-muted-foreground">{label}</p>
                    <p className="text-xl font-semibold tracking-tight">{value}</p>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Campagnes (30 derniers jours)</CardTitle>
            </CardHeader>
            <CardContent>
              {campagnes.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Aucune donnée publicitaire.{" "}
                  {aucuneConnexion
                    ? "Connectez Meta ou Google Ads dans l'onglet Connexions, puis synchronisez."
                    : metaSysteme?.campagnes === 0 && !googleConnecte
                      ? "Meta est connecté, mais le compte publicitaire n'a encore aucune campagne : les chiffres apparaîtront dès qu'une campagne roule."
                      : "Cliquez sur « Synchroniser » pour récupérer les 30 derniers jours."}
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Campagne</TableHead>
                      <TableHead>Plateforme</TableHead>
                      <TableHead className="text-right">Dépense</TableHead>
                      <TableHead className="text-right">Impressions</TableHead>
                      <TableHead className="text-right">Clics</TableHead>
                      <TableHead className="text-right">Leads</TableHead>
                      <TableHead className="text-right">CPL</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {campagnes.map((c) => (
                      <TableRow key={`${c.plateforme}:${c.campagne}`}>
                        <TableCell className="font-medium">{c.campagne}</TableCell>
                        <TableCell>
                          <Badge variant="secondary">
                            {c.plateforme === "META" ? "Meta" : "Google"}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">{formatCAD(c.depense)}</TableCell>
                        <TableCell className="text-right">
                          {c.impressions.toLocaleString("fr-CA")}
                        </TableCell>
                        <TableCell className="text-right">{c.clics.toLocaleString("fr-CA")}</TableCell>
                        <TableCell className="text-right">{c.leads}</TableCell>
                        <TableCell className="text-right">
                          {c.leads > 0 ? formatCAD(c.depense / c.leads) : "—"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="ia">
          <MarketingIaPanel configured={Boolean(process.env.OPENROUTER_API_KEY)} nomEntreprise={nom} />
        </TabsContent>

        <TabsContent value="contenu">
          <ContentBoard posts={postRows} projets={projets} />
        </TabsContent>

        <TabsContent value="marque">
          <BrandForm initial={brand} nomEntreprise={nom} />
        </TabsContent>

        <TabsContent value="connexions" className="space-y-4">
          {!operatrice ? (
            <Card>
              <CardHeader>
                <CardTitle>Meta et Google Ads</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm text-muted-foreground">
                <p>
                  Meta : {metaConnecte ? "compte publicitaire lié." : "aucun compte publicitaire lié."} Google Ads : {googleConnecte ? "compte lié." : "aucun compte lié."}
                </p>
                <p>Les comptes se lient par accès partenaire, sans mot de passe ni clé : suivez les étapes dans Réglages → Intégrations.</p>
                <Button asChild size="sm">
                  <Link href="/reglages/integrations">Ouvrir Réglages → Intégrations</Link>
                </Button>
              </CardContent>
            </Card>
          ) : (
          <>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center justify-between">
                Meta (Facebook / Instagram)
                {metaConnecte ? (
                  <Badge className="gap-1">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Connecté
                  </Badge>
                ) : (
                  <Badge variant="secondary" className="gap-1">
                    <CircleOff className="h-3.5 w-3.5" /> Non connecté
                  </Badge>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {metaSysteme ? (
                <div className="space-y-1 text-sm text-muted-foreground">
                  {metaSysteme.erreur ? (
                    <p className="text-destructive">{metaSysteme.erreur}</p>
                  ) : (
                    <>
                      <p>Jeton système permanent (n&apos;expire pas) : rien à reconnecter.</p>
                      <p>
                        Compte publicitaire : {metaSysteme.compte ?? "non défini (META_AD_ACCOUNT_ID)"}
                        {metaSysteme.campagnes !== null ? ` — ${metaSysteme.campagnes} campagne${metaSysteme.campagnes > 1 ? "s" : ""}.` : "."}
                      </p>
                      {metaSysteme.campagnes === 0 && (
                        <p>Aucune campagne pour l&apos;instant : dépenses, clics et leads apparaîtront ici dès qu&apos;une campagne roule (synchronisation chaque matin à 6 h 15, ou bouton Synchroniser).</p>
                      )}
                      <p>
                        Page : {metaSysteme.page ?? "non définie (META_PAGE_ID)"} — leads Lead Ads{" "}
                        {metaSysteme.abonne === true ? "abonnés (webhook actif)" : metaSysteme.abonne === false ? "NON abonnés" : "état inconnu"}.
                      </p>
                    </>
                  )}
                </div>
              ) : metaConnecte ? (
                <div className="space-y-1 text-sm text-muted-foreground">
                  <p>
                    {metaTokens?.user_name ? `Compte : ${metaTokens.user_name}. ` : null}
                    {metaTokens?.ad_account_id
                      ? `Compte publicitaire : act_${metaTokens.ad_account_id.replace(/^act_/, "")}.`
                      : "Aucun compte publicitaire détecté — définir META_AD_ACCOUNT_ID dans .env."}
                  </p>
                  <p>
                    {metaTokens?.page_id
                      ? `Page : ${metaTokens.page_name ?? metaTokens.page_id} — leads Lead Ads ${metaTokens.page_subscribed ? "abonnés (webhook actif)" : "NON abonnés (reconnecter)"}.`
                      : "Aucune Page Facebook détectée — les leads Lead Ads ne tomberont pas dans le CRM (reconnecter avec les permissions Pages)."}
                  </p>
                  {metaTokens?.expires_at ? (
                    <p>
                      Jeton valide jusqu&apos;au{" "}
                      {new Intl.DateTimeFormat("fr-CA", { dateStyle: "medium", timeZone: "America/Toronto" }).format(new Date(metaTokens.expires_at))}
                      {" "}(reconnecter avant, ou définir META_SYSTEM_USER_TOKEN pour un jeton permanent).
                    </p>
                  ) : null}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Métriques de campagnes (dépense, clics, leads) + réception automatique des leads Lead Ads.
                  {!metaConfigured() &&
                    " Nécessite META_APP_ID et META_APP_SECRET dans le fichier .env (app Meta Developers)."}
                </p>
              )}
              {!metaSysteme && (
                <Button asChild size="sm" variant={metaConnecte ? "outline" : "default"}>
                  <Link href="/api/auth/meta">{metaConnecte ? "Reconnecter" : "Connecter Meta"}</Link>
                </Button>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center justify-between">
                Google Ads
                {googleConnecte ? (
                  <Badge className="gap-1">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Connecté
                  </Badge>
                ) : (
                  <Badge variant="secondary" className="gap-1">
                    <CircleOff className="h-3.5 w-3.5" /> Non connecté
                  </Badge>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {googleConnecte ? (
                <p className="text-sm text-muted-foreground">
                  {googleTokens?.email ? `Compte : ${googleTokens.email}. ` : null}
                  {googleTokens?.customer_id || process.env.GOOGLE_ADS_CUSTOMER_ID
                    ? `Client Google Ads : ${googleTokens?.customer_id ?? process.env.GOOGLE_ADS_CUSTOMER_ID}.`
                    : "GOOGLE_ADS_CUSTOMER_ID manquant dans .env."}
                </p>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Lecture seule des métriques de campagnes.
                  {!googleAdsConfigured() &&
                    " Nécessite GOOGLE_ADS_CUSTOMER_ID dans le fichier .env (identifiants OAuth Gmail réutilisés)."}
                </p>
              )}
              <Button asChild size="sm" variant={googleConnecte ? "outline" : "default"}>
                <Link href="/api/auth/google-ads">
                  {googleConnecte ? "Reconnecter" : "Connecter Google Ads"}
                </Link>
              </Button>
            </CardContent>
          </Card>
          </>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
