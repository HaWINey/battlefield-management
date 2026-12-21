import { exigerConsole } from "@/lib/console/garde";
import { PageHeader } from "@/components/page-header";
import { FormulaireConsole } from "@/components/console/formulaire";
import { listerComptes, ROLES_ATTRIBUABLES } from "@/lib/console/comptes";
import { formatDateTime } from "@/lib/utils";
import { compte2fa, compteActif, compteRole } from "./actions";

export const dynamic = "force-dynamic";

/** Comptes de toutes les entreprises (console de la plateforme) : recherche, accès, 2FA, rôle par entreprise. */
export default async function ConsoleComptes({ searchParams }: { searchParams: { q?: string } }) {
  const admin = await exigerConsole();
  const comptes = await listerComptes(searchParams.q ?? "");
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Console de la plateforme" title="Comptes" description="Tous les utilisateurs des entreprises : accès, 2FA et rôle dans chaque entreprise." />
      <form method="get" className="flex gap-2">
        <input name="q" defaultValue={searchParams.q ?? ""} placeholder="Nom ou courriel" className="h-9 w-72 rounded-md border bg-background px-3 text-sm" />
        <button className="h-9 rounded-md border px-3 text-sm">Chercher</button>
      </form>
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
            <tr><th className="px-3 py-2">Compte</th><th className="px-3 py-2">Entreprises et rôles</th><th className="px-3 py-2">2FA</th><th className="px-3 py-2">Dernière connexion</th><th className="px-3 py-2">Actions</th></tr>
          </thead>
          <tbody className="divide-y">
            {comptes.map((c) => {
              const verrouille = c.id === admin.id || !!c.platformRole;
              return (
                <tr key={c.id} className={c.active ? "" : "opacity-60"}>
                  <td className="px-3 py-2 align-top">
                    <div className="font-medium">{c.name}{c.platformRole && <span className="ml-2 rounded bg-muted px-1.5 text-xs">plateforme</span>}</div>
                    <div className="text-xs text-muted-foreground">{c.email}</div>
                    {!c.active && <div className="text-xs text-destructive">Compte désactivé</div>}
                  </td>
                  <td className="space-y-1 px-3 py-2 align-top">
                    {c.memberships.length === 0 && <span className="text-xs text-muted-foreground">Aucune</span>}
                    {c.memberships.map((m) => (
                      <div key={m.organizationId} className="flex flex-wrap items-center gap-2 text-xs">
                        <span className={m.actif ? "" : "line-through"}>{m.organization.nom}</span>
                        {verrouille || m.role === "SUPERADMIN" || m.role === "SOUS_TRAITANT" ? (
                          <span className="text-muted-foreground">{m.role}</span>
                        ) : (
                          <FormulaireConsole action={compteRole} bouton="Changer" succes="Rôle changé" variante="outline" className="flex items-center gap-1">
                            <input type="hidden" name="userId" value={c.id} />
                            <input type="hidden" name="organizationId" value={m.organizationId} />
                            <select name="role" defaultValue={m.role} className="h-7 rounded border bg-background px-1 text-xs">
                              {ROLES_ATTRIBUABLES.map((r) => <option key={r} value={r}>{r}</option>)}
                            </select>
                          </FormulaireConsole>
                        )}
                      </div>
                    ))}
                  </td>
                  <td className="px-3 py-2 align-top text-xs">{c.deuxFacteursActive ? "Active" : "—"}</td>
                  <td className="px-3 py-2 align-top text-xs">{c.derniereConnexion ? formatDateTime(c.derniereConnexion) : "—"}</td>
                  <td className="px-3 py-2 align-top">
                    {verrouille ? <span className="text-xs text-muted-foreground">—</span> : (
                      <div className="flex flex-wrap gap-1">
                        <FormulaireConsole action={compteActif} bouton={c.active ? "Désactiver" : "Réactiver"} succes="Enregistré" variante={c.active ? "destructive" : "outline"} confirmer={c.active ? `Désactiver le compte de ${c.name} (toutes ses entreprises) ?` : undefined}>
                          <input type="hidden" name="userId" value={c.id} />
                          <input type="hidden" name="actif" value={c.active ? "0" : "1"} />
                        </FormulaireConsole>
                        {c.deuxFacteursActive && (
                          <FormulaireConsole action={compte2fa} bouton="Réinitialiser la 2FA" succes="2FA réinitialisée" variante="outline" confirmer={`Réinitialiser la 2FA de ${c.name} ?`}>
                            <input type="hidden" name="userId" value={c.id} />
                          </FormulaireConsole>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
