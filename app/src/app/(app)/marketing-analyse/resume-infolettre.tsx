import Link from "next/link";
import { ArrowRight, Mail } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { chargerStatsInfolettre } from "@/lib/infolettre/stats";

const pct = (n: number, d: number) => (d > 0 ? `${Math.round((n / d) * 100)} %` : "—");
const quand = (d: Date | null) => (d ? new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", weekday: "short", day: "numeric", month: "short", hour: "numeric" }).format(d) : "—");

function Chiffre({ libelle, valeur, sous }: { libelle: string; valeur: string; sous: string }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{libelle}</p>
      <p className="mt-0.5 text-xl font-semibold tabular-nums">{valeur}</p>
      <p className="text-xs text-muted-foreground">{sous}</p>
    </div>
  );
}

/** Résumé de l'infolettre hebdo ; la carte mène à la page complète (statistiques, réglages, prochain numéro). */
export async function ResumeInfolettre() {
  const s = await chargerStatsInfolettre();
  const d = s.historique[0];
  const dEnv = d?.editions.reduce((t, e) => t + e.envoyes, 0) ?? 0;
  const prochain = !s.active
    ? { valeur: "En pause", sous: "rien ne part" }
    : s.prochain
      ? { valeur: s.prochain.statut === "BLOQUEE" ? "Bloquée" : `nº ${s.prochain.numero}`, sous: quand(s.prochain.envoiAt) }
      : { valeur: "À préparer", sous: `préparation ${quand(s.prochainePreparation)}` };

  return (
    <section id="infolettre" className="scroll-mt-6">
      <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
        <span className="text-primary/70">
          <Mail className="h-4 w-4" />
        </span>
        Infolettre hebdo
      </h2>
      <Link href="/marketing-analyse/infolettre" className="group block rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-primary" data-detail="/marketing-analyse/infolettre">
        <Card className="transition-colors group-hover:border-primary/50 group-hover:bg-muted/30">
          <CardContent className="pt-6">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Chiffre libelle="Prochain envoi" valeur={prochain.valeur} sous={prochain.sous} />
              <Chiffre libelle="Abonnés" valeur={String(s.abonnes.clients + s.abonnes.referencement + s.abonnes.soustraitants)} sous={`${s.abonnes.clients} clients`} />
              <Chiffre libelle="Ouverture (dernier)" valeur={d ? pct(d.editions.reduce((t, e) => t + e.ouvreurs, 0), dEnv) : "—"} sous={d ? `nº ${d.numero}` : "aucun envoi"} />
              <Chiffre libelle="Clics (dernier)" valeur={d ? pct(d.editions.reduce((t, e) => t + e.cliqueurs, 0), dEnv) : "—"} sous={`${s.desabonnes.length} désabonnés`} />
            </div>
            <p className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-primary group-hover:underline">
              Statistiques, réglages et prochain numéro
              <ArrowRight className="h-3.5 w-3.5" />
            </p>
          </CardContent>
        </Card>
      </Link>
    </section>
  );
}
