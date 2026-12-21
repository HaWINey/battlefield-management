import { notFound } from "next/navigation";
import { dansPortail } from "@/lib/portail/organisation";
import type { ComptePortail } from "@/lib/portail/db";
import { nomEntreprise } from "@/lib/portail/entreprise";
import { mesPrix } from "@/lib/portail/lecture";
import { dateCourte } from "@/lib/portail/format";
import { Badge } from "@/components/ui/badge";
import { FormulairePrix } from "../formulaires";

export const dynamic = "force-dynamic";

const STATUT: Record<string, string> = { A_VALIDER: "à confirmer", VALIDE: "confirmé", REJETE: "non retenu" };
const fmt = (n: number | null) => (n === null ? "" : new Intl.NumberFormat("fr-CA", { style: "currency", currency: "CAD" }).format(n));

/** SES prix seulement (jamais ceux des autres sous-traitants). Tout nouveau prix est « à confirmer ». */
// Audit M3 : la page tourne dans l'organisation du COMPTE (dansPortail : compte exigé, puis avecOrganisation).
export default async function PrixPortail() {
  return dansPortail((compte, orgId) => PrixPortailOrg(compte, orgId));
}

async function PrixPortailOrg(compte: ComptePortail, orgId: string) {
  const r = await mesPrix(compte.id);
  const nom = await nomEntreprise(orgId);
  if (!r) notFound();
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight">Mes prix</h1>
        <p className="text-sm text-muted-foreground">Vos prix nous aident à vous appeler pour les bons chantiers. Chaque prix est confirmé par {nom}.</p>
      </div>
      <FormulairePrix nomEntreprise={nom} />
      {r.prix.length > 0 && (
        <ul className="divide-y rounded-lg border bg-card text-sm" data-liste-prix>
          {r.prix.map((p) => (
            <li key={p.id} className="flex flex-wrap items-baseline gap-2 p-3">
              <span className="font-medium">{p.libelle}</span>
              <span>{p.prix !== null ? fmt(p.prix) : `${fmt(p.prix_min)} à ${fmt(p.prix_max)}`} / {p.unite}</span>
              {p.note && <span className="text-xs text-muted-foreground">({p.note})</span>}
              <span className="ml-auto text-xs text-muted-foreground">{dateCourte(p.cree_le)}</span>
              <Badge variant="outline">{STATUT[p.statut] ?? p.statut}</Badge>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
