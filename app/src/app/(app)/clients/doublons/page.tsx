import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireRole } from "@/lib/session";
import { leadStageLabel } from "@/lib/labels";
import { formatDateShort } from "@/lib/utils";
import { Encadre } from "@/components/ui/encadre";
import { BoutonRelierLead, GroupeDoublons } from "@/components/doublons/groupe-doublons";
import { clientsEnDouble, leadsARelier, leadsEnDouble } from "@/lib/doublons/detection";
import type { LeadStage } from "@prisma/client";

export const dynamic = "force-dynamic";

const pl = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;

/** Doublons : clients et leads en double à fusionner, leads à relier à leur client. */
export default async function DoublonsPage() {
  await requireRole("ADMIN", "OFFICE");
  const [clients, leads, aRelier] = await Promise.all([clientsEnDouble(), leadsEnDouble(), leadsARelier()]);
  const rien = !clients.length && !leads.length && !aRelier.length;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Link href="/clients" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> Clients</Link>
      <div>
        <h1 className="text-xl font-bold tracking-tight">Doublons</h1>
        <p className="text-sm text-muted-foreground">Fiches qui semblent être la même personne (même téléphone, même courriel ou même nom). Choisis celle à garder : tout ce qui est relié aux autres y passe. Une fusion ne se défait pas ; rien n&apos;est envoyé au client.</p>
      </div>
      {rien && <Encadre ton="success" titre="Aucun doublon trouvé">Les clients et les leads en cours sont tous uniques.</Encadre>}

      {clients.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-base font-semibold">Clients en double ({clients.length})</h2>
          {clients.map((g) => {
            // Par défaut : la fiche la plus remplie (plus de leads / projets / soumissions), sinon la plus ancienne.
            const poids = (f: (typeof g.fiches)[number]) => f.leads + f.projets * 3 + f.soumissions * 2 + f.factures * 3;
            const defaut = [...g.fiches].sort((a, b) => poids(b) - poids(a) || a.creeLe.localeCompare(b.creeLe))[0].id;
            return (
              <GroupeDoublons key={g.fiches.map((f) => f.id).join("-")} type="client" raison={g.raison} defaut={defaut}
                fiches={g.fiches.map((f) => ({ id: f.id, nom: f.nom, lien: `/clients/${f.id}`, detail: `Créé le ${formatDateShort(f.creeLe)} · ${pl(f.leads, "lead")}, ${pl(f.projets, "projet")}, ${pl(f.soumissions, "soumission")}, ${pl(f.factures, "facture")}${f.telephone ? "" : " · sans téléphone"}${f.courriel ? "" : " · sans courriel"}` }))} />
            );
          })}
        </section>
      )}

      {leads.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-base font-semibold">Leads en double ({leads.length})</h2>
          {leads.map((g) => {
            const defaut = [...g.fiches].sort((a, b) => b.soumissions - a.soumissions || b.messages - a.messages || a.creeLe.localeCompare(b.creeLe))[0].id;
            return (
              <GroupeDoublons key={g.fiches.map((f) => f.id).join("-")} type="lead" raison={g.raison} defaut={defaut}
                fiches={g.fiches.map((f) => ({ id: f.id, nom: f.nom, lien: `/leads/${f.id}`, detail: `${leadStageLabel[f.etape as LeadStage] ?? f.etape} · reçu le ${formatDateShort(f.creeLe)} · ${pl(f.messages, "message")}, ${pl(f.soumissions, "soumission")}${f.clientId ? " · relié à un client" : ""}` }))} />
            );
          })}
        </section>
      )}

      {aRelier.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-base font-semibold">Leads à relier à leur client ({aRelier.length})</h2>
          <ul className="divide-y rounded-lg border bg-card">
            {aRelier.map((r) => (
              <li key={r.leadId} className="flex flex-wrap items-center gap-2 px-3 py-2.5 text-sm">
                <span className="min-w-0 flex-1"><Link href={`/leads/${r.leadId}`} className="font-medium hover:underline">{r.lead}</Link><span className="block text-xs text-muted-foreground">{r.raison} que le client « {r.client} »</span></span>
                <BoutonRelierLead leadId={r.leadId} clientId={r.clientId} client={r.client} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
