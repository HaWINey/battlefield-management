import Link from "next/link";
import { CalendarCheck, DollarSign, FileText, Trophy, Users } from "lucide-react";
import { requireRole } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { BandeauSynchroPubs } from "@/components/marketing/bandeau-synchro-pubs";
import { Card, CardContent } from "@/components/ui/card";
import { TableauDonnees } from "@/components/ui/tableau-donnees";
import { cn, formatCAD } from "@/lib/utils";
import { PERIODES_PUBS, lirePeriodePubs, performancePubs, statutCapi } from "@/lib/marketing/performance-pubs";
import { coutParEtape, periodeQuebec } from "@/lib/marketing/cout-par-lead";
import { getOrgId } from "@/lib/organisation/contexte";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import { TableauPubs } from "./tableau";
import { BoutonRattrapage, BoutonSynchro } from "./boutons";

export const dynamic = "force-dynamic";

const quand = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("fr-CA", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Toronto" }).format(new Date(iso)) : "jamais";

const COULEUR_STATUT: Record<string, string> = {
  ENVOYE: "text-success",
  TEST: "text-info",
  EN_ATTENTE: "text-warning",
  ECHEC: "text-destructive",
  IGNORE: "text-muted-foreground",
};

export default async function PubsPage({ searchParams }: { searchParams?: { p?: string } }) {
  const user = await requireRole("ADMIN", "OFFICE");
  const jours = lirePeriodePubs(searchParams?.p);
  // Coût par lead de l'en-tête : calcul UNIQUE (lib/marketing/cout-par-lead.ts), source « Facebook / Instagram (pub) »,
  // mêmes jours civils de Québec que /marketing et /marketing-analyse (L2A-36).
  const [perf, capi, orgId, unifie] = await Promise.all([
    performancePubs(jours),
    statutCapi(25),
    getOrgId(),
    coutParEtape({ ...periodeQuebec(jours), source: "Facebook / Instagram (pub)" }),
  ]);
  const t = perf.total;
  const operatrice = orgId === ORG_OPERATEUR_ID;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pubs"
        description={`Ce que chaque pub Meta coûte vraiment, du lead au contrat signé. Depuis le ${perf.depuis} ; dépenses synchronisées : ${quand(perf.derniereSynchro)}.`}
        stats={[
          { label: "Dépense", valeur: t.depense, format: "cad", icone: <DollarSign className="h-4 w-4" />, detail: unifie.coutParLead != null ? `${formatCAD(unifie.coutParLead)} / lead (${unifie.leads} leads CRM)` : undefined },
          { label: "Leads", valeur: t.leads, icone: <Users className="h-4 w-4" />, detail: `${t.leadsMeta} comptés par Meta` },
          { label: "RDV bookés", valeur: t.rdv, icone: <CalendarCheck className="h-4 w-4" />, detail: t.coutParRdv != null ? `${formatCAD(t.coutParRdv)} / RDV` : undefined },
          { label: "Soumissions", valeur: t.soumissions, icone: <FileText className="h-4 w-4" />, detail: t.coutParSoumission != null ? `${formatCAD(t.coutParSoumission)} / soumission` : undefined },
          { label: "Contrats gagnés", valeur: t.gagnes, icone: <Trophy className="h-4 w-4" />, detail: t.coutParContrat != null ? `${formatCAD(t.coutParContrat)} / contrat` : undefined },
        ]}
      >
        <div className="flex flex-wrap items-start gap-2">
          <div className="flex gap-1 rounded-lg border bg-background p-1" data-periodes>
            {PERIODES_PUBS.map((n) => (
              <Link key={n} href={`/pubs?p=${n}`} className={cn("rounded-md px-3 py-1 text-sm", n === jours ? "bg-primary text-primary-foreground" : "hover:bg-muted")}>
                {n === 365 ? "12 mois" : `${n} j`}
              </Link>
            ))}
          </div>
          <BoutonSynchro />
        </div>
      </PageHeader>

      <BandeauSynchroPubs />

      <TableauPubs pubs={perf.pubs} jours={jours} />

      {operatrice && (
        <Card>
          <CardContent className="space-y-3 p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-semibold">Envois à Meta (qualité des leads)</h2>
                <p className="text-sm text-muted-foreground">
                  Chaque changement d&apos;étape d&apos;un lead Meta est envoyé à la Conversions API pour le CRM. État : <strong>{capi.etat}</strong>
                  {capi.dataset ? ` · dataset ${capi.dataset}` : ""}.{" "}
                  {Object.entries(capi.parStatut).map(([s, n]) => `${s} ${n}`).join(" · ") || "Aucun envoi pour l'instant."}
                </p>
              </div>
              {user.role === "ADMIN" || user.role === "SUPERADMIN" ? <BoutonRattrapage /> : null}
            </div>
            <TableauDonnees
              data-tableau="envois-capi"
              dense
              exportCsv="envois-meta-capi"
              vide="Rien encore."
              colonnes={[
                { cle: "lead", titre: "Lead" },
                { cle: "evenement", titre: "Événement" },
                { cle: "moment", titre: "Moment", type: "dateHeure" },
                { cle: "statut", titre: "Statut" },
                { cle: "http", titre: "HTTP", secondaire: true },
                { cle: "reponse", titre: "Réponse de Meta", secondaire: true },
              ]}
              lignes={capi.derniers.map((e, i) => ({
                // Pas d'identifiant d'envoi dans les données : l'ordre de la requête (plus récents d'abord) sert de clé.
                id: String(i),
                href: `/leads/${e.leadId}`,
                cellules: {
                  lead: e.lead,
                  evenement: { v: e.evenement, aff: <span className="font-mono text-xs">{e.evenement}</span> },
                  moment: { v: e.moment, aff: <span className="whitespace-nowrap">{quand(e.moment)}</span> },
                  statut: {
                    v: e.essais > 1 ? `${e.statut} (${e.essais} essais)` : e.statut,
                    aff: <span className={cn("font-medium", COULEUR_STATUT[e.statut])}>{e.statut}{e.essais > 1 ? ` (${e.essais} essais)` : ""}</span>,
                  },
                  http: e.http,
                  reponse: { v: e.reponse, aff: <span className="block max-w-md truncate text-xs text-muted-foreground" title={e.reponse ?? ""}>{e.reponse ?? "—"}</span> },
                },
              }))}
            />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
