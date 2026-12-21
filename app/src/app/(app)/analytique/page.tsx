import {
  MessageSquare,
  Timer,
  Target,
  CalendarCheck,
  HardHat,
  AlertTriangle,
  ListChecks,
  Clock,
  Users,
  BadgeCheck,
  FileText,
  Percent,
  DollarSign,
  Wallet,
  Receipt,
  TrendingUp,
  Hourglass,
} from "lucide-react";
import { requireRole } from "@/lib/session";
import { getCompanyKpis, formatMinutes } from "@/lib/kpi";
import { formatCAD, cn } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { AnalystePanel } from "./analyste-panel";

export const dynamic = "force-dynamic";

export default async function AnalytiquePage() {
  await requireRole("ADMIN", "OFFICE");
  const k = await getCompanyKpis();

  const pct = (v: number | null) => (v === null ? "—" : `${v} %`);
  const projEnCours = k.projets.parStatut["EN_COURS"] ?? 0;
  const projTermines = k.projets.parStatut["TERMINE"] ?? 0;

  return (
    <div>
      <PageHeader
        title="Analytique"
        description="Les indicateurs clés de la compagnie, tous secteurs confondus"
      />

      <div className="space-y-8">
        <Section titre="Leads & réponse">
          <Kpi
            icon={<Timer className="h-4 w-4" />}
            label="Premier contact (30 j)"
            value={formatMinutes(k.leads.tempsPremiereReponseMin)}
            hint={`médiane, heures 8 h – 20 h · texto ${formatMinutes(k.leads.premierContactParCanalMin.SMS)} · courriel ${formatMinutes(k.leads.premierContactParCanalMin.EMAIL)}`}
          />
          <Kpi
            icon={<MessageSquare className="h-4 w-4" />}
            label="Réponse en conversation"
            value={formatMinutes(k.leads.tempsReponseConversationMin)}
            hint="message reçu → réponse envoyée"
          />
          <Kpi
            icon={<Target className="h-4 w-4" />}
            label="Conversion (90 j)"
            value={pct(k.leads.tauxConversionPct)}
            hint={`${k.leads.nouveauxMois} nouveaux ce mois-ci (${k.leads.nouveauxMoisDernier} le mois dernier)`}
          />
          <Kpi
            icon={<CalendarCheck className="h-4 w-4" />}
            label="RDV à venir"
            value={String(k.leads.rdvAVenir)}
            hint={`${k.leads.conversationsActives} conversations actives · ${k.leads.messagesIa7j} messages IA (7 j)`}
          />
        </Section>

        <Section titre="Projets & chantiers">
          <Kpi
            icon={<HardHat className="h-4 w-4" />}
            label="Complétion moyenne"
            value={pct(k.projets.completionMoyennePct)}
            hint={`${projEnCours} en cours · ${projTermines} terminés`}
          />
          <Kpi
            icon={<AlertTriangle className="h-4 w-4" />}
            label="Projets en retard"
            value={String(k.projets.enRetard)}
            alert={k.projets.enRetard > 0}
            hint="date de fin dépassée"
          />
          <Kpi
            icon={<ListChecks className="h-4 w-4" />}
            label="Tâches ouvertes"
            value={String(k.projets.tachesOuvertes)}
            hint={`${k.projets.tachesEnRetard} en retard`}
            alert={k.projets.tachesEnRetard > 0}
          />
        </Section>

        <Section titre="Équipe & pointage">
          <Kpi
            icon={<Clock className="h-4 w-4" />}
            label="Heures cette semaine"
            value={`${k.equipe.heuresSemaine.toFixed(1).replace(".", ",")} h`}
            hint={`${formatCAD(k.equipe.coutSemaine)} de main-d'œuvre`}
          />
          <Kpi
            icon={<Hourglass className="h-4 w-4" />}
            label="Heures supp (semaine)"
            value={`${k.equipe.heuresSuppSemaine.toFixed(1).replace(".", ",")} h`}
            alert={k.equipe.heuresSuppSemaine > 0}
          />
          <Kpi
            icon={<Users className="h-4 w-4" />}
            label="Sur le terrain maintenant"
            value={String(k.equipe.punchsActifs)}
            hint={`${k.equipe.employesActifs} employés actifs`}
          />
          <Kpi
            icon={<BadgeCheck className="h-4 w-4" />}
            label="Pointages approuvés (30 j)"
            value={pct(k.equipe.tauxApprobationPct)}
            hint={`${k.equipe.heuresMois.toFixed(0)} h ce mois-ci`}
          />
        </Section>

        <Section titre="Ventes & soumissions">
          <Kpi
            icon={<FileText className="h-4 w-4" />}
            label="Acceptées ce mois-ci"
            value={`${k.ventes.devisAcceptesMois} / ${k.ventes.devisEnvoyesMois}`}
            hint={formatCAD(k.ventes.valeurAccepteeMois)}
          />
          <Kpi
            icon={<Percent className="h-4 w-4" />}
            label="Taux d'acceptation (90 j)"
            value={pct(k.ventes.tauxAcceptationPct)}
          />
          <Kpi
            icon={<TrendingUp className="h-4 w-4" />}
            label="Valeur du pipeline"
            value={formatCAD(k.ventes.valeurPipeline)}
            hint="brouillons + envoyées"
          />
          <Kpi
            icon={<Timer className="h-4 w-4" />}
            label="Délai de décision"
            value={k.ventes.delaiAcceptationJours !== null ? `${k.ventes.delaiAcceptationJours} j` : "—"}
            hint="envoi → acceptation (approx.)"
          />
        </Section>

        <Section titre="Finances">
          <Kpi
            icon={<DollarSign className="h-4 w-4" />}
            label="Facturé ce mois-ci (hors taxes)"
            value={formatCAD(k.finance.factureMois)}
          />
          <Kpi
            icon={<Wallet className="h-4 w-4" />}
            label="Encaissé ce mois-ci"
            value={formatCAD(k.finance.encaisseMois)}
          />
          <Kpi
            icon={<Receipt className="h-4 w-4" />}
            label="Comptes clients"
            value={formatCAD(k.finance.comptesClients)}
            hint="facturé, pas encore payé"
            alert={k.finance.comptesClients > 0}
          />
          <Kpi
            icon={<TrendingUp className="h-4 w-4" />}
            label="Marge brute (mois)"
            value={pct(k.finance.margeBruteMoisPct)}
            hint={`dépenses ${formatCAD(k.finance.depensesMois)} · M.O. ${formatCAD(k.finance.coutMoMois)}`}
          />
        </Section>

        <AnalystePanel configured={!!process.env.OPENROUTER_API_KEY} />
      </div>
    </div>
  );
}

function Section({ titre, children }: { titre: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
        {titre}
      </h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{children}</div>
    </section>
  );
}

function Kpi({
  icon,
  label,
  value,
  hint,
  alert,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  hint?: string;
  alert?: boolean;
}) {
  return (
    <Card className={cn("transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md", alert && "border-warning/50")}>
      <CardContent className="pt-6">
        <div className="mb-1 flex items-center gap-2 text-xs text-muted-foreground">
          <span className={cn("text-primary/70", alert && "text-warning")}>{icon}</span>
          {label}
        </div>
        <p className="text-2xl font-bold tabular-nums">{value}</p>
        {hint && <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>}
      </CardContent>
    </Card>
  );
}
