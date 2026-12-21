import Link from "next/link";
import { Mail, MessageSquare } from "lucide-react";
import type { FilBoite } from "@/lib/messages/boite";
import { PAR_PAGE, adresseBoite, auteurDernier, dureeEnMots, niveauAttente, type FiltresBoite } from "@/lib/messages/boite-logique";
import { cn, formatDateTime } from "@/lib/utils";
import { EtatVide } from "@/components/ui/etat-vide";
import { PastilleType } from "@/components/leads/pastille-type";

const COULEUR_ATTENTE = { normal: "text-muted-foreground", orange: "text-warning", rouge: "text-destructive font-medium" } as const;

/** Liste des fils (colonne de gauche) : une ligne = un lead, lien qui ouvre son fil à droite. Composant serveur. */
export function ListeFils({
  fils,
  filtres,
  selection,
  plus,
  total,
  nomIa,
  maintenant,
}: {
  fils: FilBoite[];
  filtres: FiltresBoite;
  selection: string | null;
  plus: boolean;
  total: number;
  nomIa: string;
  maintenant: Date;
}) {
  if (fils.length === 0) {
    return filtres.vue === "a-repondre" ? (
      <EtatVide cadre titre="Rien à répondre. Bravo." phrase="Chaque client qui écrit apparaîtra ici jusqu'à ce qu'on lui réponde."
        secondaire={{ libelle: "Voir tous les messages", href: adresseBoite({ ...filtres, vue: "tous", limite: undefined }) }} />
    ) : (
      <EtatVide cadre titre="Aucune conversation dans ce filtre" action={{ libelle: "Retour à « À répondre »", href: adresseBoite({ canal: filtres.canal }) }} />
    );
  }
  return (
    <div className="space-y-2">
      <ul className="divide-y rounded-lg border bg-card" data-boite-messages>
        {fils.map((f) => {
          const courriel = f.dernier.canal === "EMAIL";
          const actif = f.leadId === selection;
          return (
            <li key={f.leadId}>
              <Link
                href={adresseBoite({ ...filtres, lead: f.leadId })}
                aria-current={actif ? "true" : undefined}
                className={cn("block space-y-1 px-3 py-2.5 hover:bg-muted/50", actif && "bg-muted")}
              >
                <div className="flex items-center gap-1.5">
                  <span className="min-w-0 flex-1 truncate font-medium">{f.nom}</span>
                  <PastilleType categorie={f.categorie} compacte />
                  <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                    {courriel ? <Mail className="h-3.5 w-3.5" /> : <MessageSquare className="h-3.5 w-3.5" />}
                    {courriel ? "Courriel" : "Texto"}
                  </span>
                </div>
                <p className="truncate text-sm text-muted-foreground">
                  <span className="font-medium text-foreground">{auteurDernier(f.dernier, nomIa)} :</span> {f.dernier.extrait}
                </p>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
                  {f.aRepondre && f.recuLe ? (
                    <span className={COULEUR_ATTENTE[niveauAttente(f.recuLe, maintenant)]} title={`Reçu le ${formatDateTime(f.recuLe)}`}>
                      attend depuis {dureeEnMots(f.recuLe, maintenant)}
                    </span>
                  ) : (
                    <span className="text-muted-foreground">{formatDateTime(f.dernier.le)}</span>
                  )}
                  {f.engagementStatus === "HANDOFF" && <span className="text-warning">passé à l&apos;humain</span>}
                  {f.desabonne && <span className="text-destructive">désabonné</span>}
                  <span className="ml-auto text-muted-foreground">{f.assigne ?? "Non assigné"}</span>
                </div>
              </Link>
            </li>
          );
        })}
      </ul>
      <p className="text-center text-xs text-muted-foreground">
        {fils.length} sur {total}
        {plus && (
          <>
            {" · "}
            <Link className="underline hover:text-foreground" href={adresseBoite({ ...filtres, limite: filtres.limite + PAR_PAGE, lead: selection })}>
              Voir plus
            </Link>
          </>
        )}
      </p>
    </div>
  );
}
