import Link from "next/link";
import { exigerConsole } from "@/lib/console/garde";
import { tableauDeBord } from "@/lib/console/tableau";
import { cloreSupportsExpires } from "@/lib/console/support";
import { etatSante } from "@/lib/sante";
import { PageHeader } from "@/components/page-header";
import { ignorerErreur } from "@/lib/journal";

export const dynamic = "force-dynamic";

const usd = (n: number) => `${n.toLocaleString("fr-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $ US`;

/** Tableau de bord de la plateforme (module 13 §3.1, T13.10). */
export default async function ConsoleTableauDeBord() {
  await exigerConsole();
  await cloreSupportsExpires().catch(ignorerErreur("console.supports"));
  const [t, sante] = await Promise.all([tableauDeBord(), etatSante()]);
  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Console de la plateforme"
        title="Tableau de bord"
        description="Toutes les entreprises de Battlefield."
        stats={[
          { label: "Entreprises actives", valeur: t.statuts.ACTIVE, href: "/admin/entreprises?statut=ACTIVE", detail: `${t.totalEntreprises} au total` },
          { label: "En essai", valeur: t.statuts.ESSAI, href: "/admin/entreprises?statut=ESSAI" },
          { label: "Suspendues", valeur: t.statuts.SUSPENDUE, alerte: t.statuts.SUSPENDUE > 0, href: "/admin/entreprises?statut=SUSPENDUE" },
          { label: "Utilisateurs actifs (7 j)", valeur: t.actifs7j, detail: `${t.actifs30j} sur 30 jours` },
          { label: "Inscriptions en attente", valeur: t.inscriptionsEnAttente, href: "/admin/inscriptions", alerte: t.inscriptionsEnAttente > 0 },
          { label: "Tâches en échec (24 h)", valeur: t.jobsEchoues24h, alerte: t.jobsEchoues24h > 0, href: "/admin/plateforme", detail: `${t.connexionsRefusees24h} connexion(s) refusée(s)` },
        ]}
      />
      <section className="space-y-2">
        <h2 className="text-base font-medium">Coûts IA du mois — {usd(t.coutIaTotal)}</h2>
        <ul className="divide-y rounded-md border text-sm">
          {t.coutsIa.length === 0 && <li className="px-4 py-3 text-muted-foreground">Aucun coût ce mois-ci.</li>}
          {t.coutsIa.map((c) => (
            <li key={c.id} className="flex justify-between gap-2 px-4 py-2">
              <Link href={`/admin/entreprises/${c.id}`} className="hover:underline">{c.nom}</Link>
              <span>{usd(c.usd)}</span>
            </li>
          ))}
        </ul>
      </section>
      <section className="space-y-2">
        <h2 className="text-base font-medium">Santé</h2>
        {sante.problemes.length === 0 ? (
          <p className="text-sm text-success">Aucun problème signalé.</p>
        ) : (
          <ul className="list-disc space-y-1 pl-5 text-sm text-destructive">
            {sante.problemes.map((p) => <li key={p}>{p}</li>)}
          </ul>
        )}
      </section>
    </div>
  );
}
