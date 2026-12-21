import { dansPortail } from "@/lib/portail/organisation";
import type { ComptePortail } from "@/lib/portail/db";
import { ChangerMotDePasse } from "./changer-mot-de-passe";

export const dynamic = "force-dynamic";

/** Mon compte : identifiant et changement du mot de passe. */
// Audit M3 : la page tourne dans l'organisation du COMPTE (dansPortail : compte exigé, puis avecOrganisation).
export default async function ComptePortailPage() {
  return dansPortail((compte) => ComptePortailPageOrg(compte));
}

async function ComptePortailPageOrg(compte: ComptePortail) {
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight">Mon compte</h1>
        <p className="text-sm text-muted-foreground">
          {compte.nom} — identifiant : <span className="font-medium text-foreground">{compte.courriel}</span>
        </p>
      </div>
      <section className="rounded-lg border bg-card p-4">
        <h2 className="mb-3 font-semibold">Changer mon mot de passe</h2>
        <ChangerMotDePasse />
      </section>
    </div>
  );
}
