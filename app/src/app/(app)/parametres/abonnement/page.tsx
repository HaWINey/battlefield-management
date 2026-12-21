import { requireRole } from "@/lib/session";
import { getOrgId } from "@/lib/organisation/contexte";
import { PageHeader } from "@/components/page-header";
import { CATEGORIES, etatAcces, formatOctets, utilisation } from "@/lib/acces/vue";

export const dynamic = "force-dynamic";

function Barre({ valeur, limite }: { valeur: number; limite: number | null }) {
  if (limite === null || limite <= 0) return null;
  const pct = Math.min(100, Math.round((valeur / limite) * 100));
  return (
    <div className="mt-1 h-1.5 w-full rounded bg-muted" aria-hidden>
      <div className={`h-1.5 rounded ${pct >= 95 ? "bg-destructive" : pct >= 80 ? "bg-warning" : "bg-primary"}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

/**
 * Abonnement de l'entreprise (module 13 R12) : plan, fonctions incluses, utilisation (stockage, IA, envois, utilisateurs).
 * Lecture seule ; les changements passent par l'exploitant de la plateforme.
 */
export default async function AbonnementPage() {
  await requireRole("ADMIN", "OFFICE");
  const orgId = await getOrgId();
  const [e, u] = await Promise.all([etatAcces(orgId), utilisation(orgId)]);
  const lignes = [
    { nom: "Stockage", texte: `${formatOctets(u.stockage.octets)} sur ${u.stockage.limiteOctets === null ? "illimité" : formatOctets(u.stockage.limiteOctets)}`, v: u.stockage.octets, l: u.stockage.limiteOctets, cle: "stockage" },
    { nom: "IA ce mois-ci", texte: `${u.ia.coutMoisUsd.toFixed(2)} $ US${u.ia.budgetUsd === null ? "" : ` sur ${u.ia.budgetUsd} $ US`}`, v: u.ia.coutMoisUsd, l: u.ia.budgetUsd, cle: "ia" },
    ...u.compteurs.map((c) => ({ nom: c.libelle.charAt(0).toUpperCase() + c.libelle.slice(1), texte: c.limite === null ? "illimité" : `${c.valeur} sur ${c.limite}`, v: c.valeur, l: c.limite, cle: c.cle })),
    { nom: "Utilisateurs actifs", texte: `${u.utilisateurs.actifs}${u.utilisateurs.limite === null ? "" : ` sur ${u.utilisateurs.limite}`}`, v: u.utilisateurs.actifs, l: u.utilisateurs.limite, cle: "utilisateurs" },
  ];
  return (
    <div className="space-y-8">
      <PageHeader title="Abonnement" description={`Plan ${e.plan.code ?? "—"} — ${e.plan.nom}. Fonctions incluses et utilisation de votre entreprise.`} />
      <section className="space-y-2">
        <h2 className="text-base font-medium">Utilisation</h2>
        <ul className="grid gap-3 sm:grid-cols-2">
          {lignes.map((x) => (
            <li key={x.cle} className="rounded-md border px-4 py-3 text-sm" data-utilisation={x.cle}>
              <div className="flex flex-wrap justify-between gap-x-2"><span>{x.nom}</span><span className="text-muted-foreground">{x.texte}</span></div>
              <Barre valeur={x.v} limite={x.l} />
            </li>
          ))}
        </ul>
      </section>
      <section className="space-y-4">
        <h2 className="text-base font-medium">Fonctions</h2>
        {CATEGORIES.map((cat) => {
          const f = e.fonctions.filter((x) => x.categorie === cat && !x.aVenir);
          if (!f.length) return null;
          return (
            <div key={cat} className="space-y-1">
              <h3 className="text-sm font-medium">{cat}</h3>
              <ul className="grid gap-1 text-sm sm:grid-cols-2">
                {f.map((x) => (
                  <li key={x.cle} data-fonction={x.cle} data-effective={x.effective ? "oui" : "non"} className={x.effective ? "" : "text-muted-foreground"}>
                    {x.effective ? "✓" : "—"} {x.libelle}
                    {!x.effective && <span className="text-xs"> (non incluse{x.lectureSeule ? " ; vos données restent consultables" : ""})</span>}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </section>
    </div>
  );
}
