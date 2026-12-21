import Link from "next/link";
import { ArrowRight, Handshake } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { chargerStatsPartenaires } from "@/lib/partenaires/stats";

const pct = (n: number, d: number) => (d > 0 ? `${Math.round((n / d) * 1000) / 10} %` : "—");

function Chiffre({ libelle, valeur, sous }: { libelle: string; valeur: string; sous: string }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{libelle}</p>
      <p className="mt-0.5 text-xl font-semibold tabular-nums">{valeur}</p>
      <p className="text-xs text-muted-foreground">{sous}</p>
    </div>
  );
}

/**
 * Résumé de la campagne de référencement (demande de l'admin, 2026-11-06) : quelques
 * chiffres clés ; toute la carte mène à l'analyse complète (/referencement/statistiques).
 */
export async function ResumeReferencement() {
  const { stats } = await chargerStatsPartenaires();
  const g = stats.global;
  const c = g.contactes;

  return (
    <section id="referencement" className="scroll-mt-6">
      <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
        <span className="text-primary/70"><Handshake className="h-4 w-4" /></span>
        Campagne de référencement (partenaires)
      </h2>
      <Link
        href="/referencement/statistiques"
        className="group block rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        data-detail="/referencement/statistiques"
      >
        <Card className="transition-colors group-hover:border-primary/50 group-hover:bg-muted/30">
          <CardContent className="pt-6">
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              <Chiffre libelle="Contactés" valeur={String(c)} sous={`sur ${g.total} partenaires`} />
              <Chiffre libelle="Taux de réponse" valeur={pct(g.reponses, c)} sous={`${g.reponses} réponses`} />
              <Chiffre libelle="Intéressés" valeur={String(g.interesses)} sous={`${pct(g.interesses, c)} des contactés`} />
              <Chiffre libelle="Ententes signées" valeur={String(g.ententesSignees)} sous={`sur ${g.ententesEnvoyees} envoyées`} />
            </div>
            <p className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-primary group-hover:underline">
              Voir l&apos;analyse complète
              <ArrowRight className="h-3.5 w-3.5" />
            </p>
          </CardContent>
        </Card>
      </Link>
    </section>
  );
}
