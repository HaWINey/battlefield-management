import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarRange, ChevronRight, MapPin } from "lucide-react";
import { dansPortail } from "@/lib/portail/organisation";
import type { ComptePortail } from "@/lib/portail/db";
import { accueil } from "@/lib/portail/lecture";
import { dateCourte } from "@/lib/portail/format";

export const dynamic = "force-dynamic";

/** Accueil du portail : les chantiers attitrés (et actifs) du sous-traitant. */
// Audit M3 : la page tourne dans l'organisation du COMPTE (dansPortail : compte exigé, puis avecOrganisation).
export default async function AccueilPortail() {
  return dansPortail((compte) => AccueilPortailOrg(compte));
}

async function AccueilPortailOrg(compte: ComptePortail) {
  const a = await accueil(compte.id);
  if (!a) notFound();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight">Bonjour {a.compte.nom}</h1>
        {a.sousTraitant && <p className="text-sm text-muted-foreground">{a.sousTraitant.nom} · {a.sousTraitant.specialite}</p>}
      </div>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Mes chantiers</h2>
        {a.projets.length === 0 ? (
          <p className="rounded-lg border bg-card p-5 text-sm text-muted-foreground" data-aucun-chantier>
            Aucun chantier ne vous est attitré pour le moment.
          </p>
        ) : (
          <ul className="space-y-2" data-liste-chantiers>
            {a.projets.map((p) => (
              <li key={p.id}>
                <Link
                  href={`/portail/projets/${p.id}`}
                  className="flex items-center gap-3 rounded-lg border bg-card p-4 transition-colors hover:bg-muted/50"
                  data-chantier={p.id}
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{p.nom}</p>
                    <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
                      <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{[p.adresse, p.ville].filter(Boolean).join(", ") || "Adresse à venir"}</span>
                      <span className="inline-flex items-center gap-1"><CalendarRange className="h-3.5 w-3.5" />{dateCourte(p.date_debut)} → {dateCourte(p.date_fin)}</span>
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">{p.nb_taches} tâche{p.nb_taches > 1 ? "s" : ""} pour vous</p>
                  </div>
                  <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
