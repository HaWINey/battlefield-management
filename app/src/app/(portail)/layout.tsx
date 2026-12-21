import Link from "next/link";
import { redirect } from "next/navigation";
import { HardHat, LogOut } from "lucide-react";
import { etatPortailOrganisation } from "@/lib/portail/organisation";
import { nomEntreprise, themeEntreprise } from "@/lib/portail/entreprise";
import { signOutAction } from "@/lib/actions/auth";
import { Button } from "@/components/ui/button";
import { StyleMarque } from "@/components/marque/style-marque";

export const dynamic = "force-dynamic";
export const metadata = { title: "Portail des sous-traitants" };

/**
 * Gabarit du PORTAIL, entièrement séparé du CRM : aucun menu, aucune recherche, aucun chat du CRM.
 * Un employé de Exemple est renvoyé au CRM ; un anonyme, à la connexion.
 */
export default async function GabaritPortail({ children }: { children: React.ReactNode }) {
  const { e, orgId } = await etatPortailOrganisation();
  if (e.etat === "non-connecte") redirect("/login");
  if (e.etat === "pas-sous-traitant") redirect("/dashboard");
  // Audit M3 : nom et thème de l'organisation du COMPTE (fiche du sous-traitant), jamais l'opératrice par repli ;
  // fiche inconnue → nom neutre, aucun thème. Thème (module 13 R19) : opératrice → rien (inchangé).
  const nom = orgId ? await nomEntreprise(orgId) : "l'entreprise";
  const theme = orgId ? await themeEntreprise(orgId) : null;

  return (
    <div className="mx-auto flex min-h-dvh max-w-3xl flex-col px-4 pb-16">
      <StyleMarque theme={theme} />
      <header className="flex flex-wrap items-center gap-3 border-b py-4">
        <Link href="/portail" className="flex items-center gap-2 font-semibold">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <HardHat className="h-5 w-5" />
          </span>
          <span className="leading-tight">
            {nom}
            <span className="block text-xs font-normal text-muted-foreground">Portail des sous-traitants</span>
          </span>
        </Link>
        {e.etat === "ok" && (
          <nav className="ml-auto flex flex-wrap items-center gap-1 text-sm">
            <Link href="/portail" className="rounded-md px-2 py-1 hover:bg-muted">Mes chantiers</Link>
            <Link href="/portail/prix" className="rounded-md px-2 py-1 hover:bg-muted">Mes prix</Link>
            <Link href="/portail/conformite" className="rounded-md px-2 py-1 hover:bg-muted">Conformité</Link>
            <Link href="/portail/compte" className="rounded-md px-2 py-1 hover:bg-muted">Mon compte</Link>
          </nav>
        )}
        <form action={signOutAction} className={e.etat === "ok" ? "" : "ml-auto"}>
          <Button variant="ghost" size="sm" className="gap-1.5" data-deconnexion>
            <LogOut className="h-4 w-4" /> Déconnexion
          </Button>
        </form>
      </header>

      <main className="flex-1 py-6">
        {e.etat === "ok" ? (
          children
        ) : (
          <div className="rounded-lg border bg-card p-6 text-sm" data-portail-indisponible={e.etat}>
            {e.etat === "suspendu"
              ? "Le portail est temporairement indisponible."
              : e.etat === "ferme"
              ? `Le portail n'est pas encore ouvert. Communiquez avec ${nom}.`
              : `Votre accès au portail a été désactivé. Communiquez avec ${nom} si c'est une erreur.`}
          </div>
        )}
      </main>
    </div>
  );
}
