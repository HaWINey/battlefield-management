import { notFound } from "next/navigation";
import { dansPortail } from "@/lib/portail/organisation";
import type { ComptePortail } from "@/lib/portail/db";
import { nomCourtEntreprise, nomEntreprise } from "@/lib/portail/entreprise";
import { mesConformites } from "@/lib/portail/lecture";
import { LIBELLE_CONFORMITE, TYPES_CONFORMITE } from "@/lib/portail/conformite";
import { dateCourte } from "@/lib/portail/format";
import { Badge } from "@/components/ui/badge";
import { EnvoyerPieceConformite } from "./envoyer-piece";

export const dynamic = "force-dynamic";

/** Libellés de statut ; « à vérifier par <entreprise> » (Exemple : « par Exemple », comme avant). */
const statuts = (nom: string): Record<string, string> => ({ A_VERIFIER: `à vérifier par ${nom}`, VALIDE: "validée", REFUSE: "refusée" });

/** Licence RBQ, attestation CNESST, assurance : le sous-traitant envoie ses pièces, Exemple les vérifie. */
// Audit M3 : la page tourne dans l'organisation du COMPTE (dansPortail : compte exigé, puis avecOrganisation).
export default async function ConformitePortail() {
  return dansPortail((compte, orgId) => ConformitePortailOrg(compte, orgId));
}

async function ConformitePortailOrg(compte: ComptePortail, orgId: string) {
  const r = await mesConformites(compte.id);
  const nom = await nomEntreprise(orgId);
  if (!r) notFound();
  const STATUT = statuts(await nomCourtEntreprise(orgId));
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight">Conformité</h1>
        <p className="text-sm text-muted-foreground">
          Envoyez ici votre licence RBQ, votre attestation de conformité CNESST et votre preuve d&apos;assurance responsabilité civile,
          surtout quand elles sont renouvelées. {nom} vérifie chaque pièce.
        </p>
      </div>
      <EnvoyerPieceConformite types={TYPES_CONFORMITE.map((t) => ({ cle: t, libelle: LIBELLE_CONFORMITE[t] }))} nomEntreprise={nom} />
      {r.pieces.length > 0 && (
        <ul className="divide-y rounded-lg border bg-card text-sm" data-liste-conformite>
          {r.pieces.map((p) => (
            <li key={p.id} className="flex flex-wrap items-baseline gap-2 p-3">
              <span className="font-medium">{LIBELLE_CONFORMITE[p.type]}</span>
              {p.numero && <span className="text-muted-foreground">n° {p.numero}</span>}
              {p.expire_le && <span className="text-muted-foreground">expire le {dateCourte(p.expire_le)}</span>}
              <span className="ml-auto text-xs text-muted-foreground">envoyée le {dateCourte(p.cree_le)}</span>
              <Badge variant={p.statut === "VALIDE" ? "success" : p.statut === "REFUSE" ? "destructive" : "outline"}>{STATUT[p.statut]}</Badge>
              {p.motif_refus && <p className="w-full text-xs text-destructive">{p.motif_refus}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
