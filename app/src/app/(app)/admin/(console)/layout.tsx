import Link from "next/link";
import { exigerConsole } from "@/lib/console/garde";

export const dynamic = "force-dynamic";

const LIENS = [
  { href: "/admin", label: "Tableau de bord" },
  { href: "/admin/entreprises", label: "Entreprises" },
  { href: "/admin/organisations", label: "Nouvelle entreprise" },
  { href: "/admin/comptes", label: "Comptes" },
  { href: "/admin/plans", label: "Plans" },
  { href: "/admin/inscriptions", label: "Inscriptions" },
  { href: "/admin/annonces", label: "Annonces" },
  { href: "/admin/retroaction", label: "Rétroaction" },
  { href: "/admin/conformite", label: "Conformité" },
  { href: "/admin/plateforme", label: "Journal et santé" },
  { href: "/admin/courriel", label: "Courriel de la plateforme" },
  { href: "/admin/liaisons-pub", label: "Liaisons pub" },
  { href: "/admin/canaux-entrants", label: "Canaux entrants" },
];

/**
 * Console de la PLATEFORME (module 13 §3, T13.2) : SUPER_ADMIN de la plateforme seulement (rôle lu en base, 2FA, 8 h).
 * Chaque page et chaque action refait le contrôle (le gabarit n'est pas rejoué à chaque navigation).
 */
export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  await exigerConsole();
  return (
    <div className="space-y-6" data-console-plateforme>
      <nav className="flex flex-wrap gap-1 border-b pb-2 text-sm">
        {LIENS.map((l) => (
          <Link key={l.href} href={l.href} className="rounded-md px-3 py-1.5 text-muted-foreground hover:bg-muted hover:text-foreground">
            {l.label}
          </Link>
        ))}
      </nav>
      {children}
    </div>
  );
}
