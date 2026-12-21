import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { exigerConsole } from "@/lib/console/garde";
import { PageHeader } from "@/components/page-header";
import { formatDateTime } from "@/lib/utils";
import { journalOrganisation, LIBELLE_ETAT, statutInvitation } from "@/lib/organisation/invitation";
import { BoutonRenvoyer, FormulaireOrganisation } from "./formulaire";

export const dynamic = "force-dynamic";

const COULEUR_ETAT = { EN_ATTENTE: "text-warning", ACCEPTEE: "text-success", EXPIREE: "text-destructive" } as const;

/** Organisations de la plateforme (T7.9, R6 ; invitation du propriétaire T13.5) — console de la plateforme seulement. */
export default async function OrganisationsPage() {
  await exigerConsole(); // console de la plateforme (SUPER_ADMIN, 2FA, 8 h)
  const orgs = await prisma.organization.findMany({
    orderBy: { createdAt: "asc" },
    select: { id: true, nom: true, estOperateur: true, createdAt: true, plan: { select: { code: true } }, _count: { select: { memberships: true } } },
  });
  // Invitation et journal : organisations invitées seulement (rien n'est lu ni affiché de plus pour l'opératrice).
  const details = new Map(
    await Promise.all(
      orgs.filter((o) => !o.estOperateur).map(async (o) => { const [invitation, journal] = await Promise.all([statutInvitation(o.id), journalOrganisation(o.id)]); return [o.id, { invitation, journal }] as const; }),
    ),
  );
  return (
    <div className="space-y-8">
      <PageHeader title="Organisations" description="Entreprises de la plateforme. Une nouvelle entreprise reçoit le plan comptable modèle, les taxes du Québec et des séquences à zéro." />
      <p className="text-sm">
        <Link href="/admin/plans" className="text-primary underline-offset-4 hover:underline">Plans de la plateforme →</Link>
      </p>
      <section className="space-y-2">
        <ul className="divide-y rounded-md border">
          {orgs.map((o) => {
            const d = details.get(o.id);
            const inv = d?.invitation;
            return (
              <li key={o.id} className="space-y-2 px-4 py-3 text-sm" data-organisation={o.id}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">
                    {o.nom}
                    {o.estOperateur && <span className="ml-2 text-xs text-muted-foreground">(opératrice)</span>}
                  </span>
                  <span className="flex flex-wrap gap-3 text-xs">
                    <span className="text-muted-foreground">Plan {o.plan?.code ?? "—"}</span>
                    <Link href={`/admin/organisations/${o.id}/acces`} className="text-primary underline-offset-4 hover:underline">Accès aux modules</Link>
                    <Link href={`/admin/organisations/${o.id}/quotas`} className="text-primary underline-offset-4 hover:underline">Quotas</Link>
                  </span>
                  <span className="text-muted-foreground">
                    {o._count.memberships} membre{o._count.memberships > 1 ? "s" : ""} · créée le {o.createdAt.toISOString().slice(0, 10)}
                  </span>
                </div>
                {inv && (
                  <div className="flex flex-wrap items-center justify-between gap-2" data-invitation={inv.etat}>
                    <span>
                      Invitation de {inv.nom} ({inv.courriel}) : <span className={`font-medium ${COULEUR_ETAT[inv.etat]}`}>{LIBELLE_ETAT[inv.etat]}</span>
                      <span className="text-muted-foreground">
                        {inv.etat === "ACCEPTEE" && inv.utiliseLe ? ` le ${formatDateTime(inv.utiliseLe)}` : ` · expire${inv.etat === "EXPIREE" ? "e depuis" : " le"} ${formatDateTime(inv.expireLe)}`}
                      </span>
                    </span>
                    {inv.etat !== "ACCEPTEE" && <BoutonRenvoyer organizationId={o.id} />}
                  </div>
                )}
                {d && d.journal.length > 0 && (
                  <details>
                    <summary className="cursor-pointer text-xs text-muted-foreground">Journal ({d.journal.length})</summary>
                    <ul className="mt-1 space-y-1 text-xs text-muted-foreground">
                      {d.journal.map((j) => (
                        <li key={j.id}>{formatDateTime(j.createdAt)} — {j.userName} — {j.summary}</li>
                      ))}
                    </ul>
                  </details>
                )}
              </li>
            );
          })}
        </ul>
      </section>
      <section className="space-y-2">
        <h2 className="text-base font-medium">Nouvelle organisation</h2>
        <p className="text-sm text-muted-foreground">
          Le propriétaire reçoit le rôle Administrateur. Courriel d&apos;un compte existant : il est ajouté
          comme administrateur et reçoit un avis. Courriel inconnu : un compte est créé et une invitation lui est envoyée (lien à usage
          unique, valide 72 h, pour choisir son mot de passe ; la vérification en deux étapes est exigée à la première connexion).
        </p>
        <FormulaireOrganisation />
      </section>
    </div>
  );
}
