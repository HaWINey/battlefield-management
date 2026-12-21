import Link from "next/link";
import { signOutAction } from "@/lib/actions/auth";

/**
 * Cadre du compte de la PLATEFORME (aucune organisation) : pas de menu du CRM, pas de sélecteur d'entreprise, pas de thème
 * d'entreprise. La navigation de la console est dans app/(app)/admin/(console)/layout.tsx.
 */
export function CadrePlateforme({ nom, children }: { nom: string; children: React.ReactNode }) {
  return (
    <div className="min-h-dvh bg-background">
      <header className="flex items-center justify-between border-b px-4 py-3 md:px-6">
        <Link href="/admin" className="font-semibold">Battlefield — Console de la plateforme</Link>
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <Link href="/securite" className="hover:text-foreground">{nom}</Link>
          <form action={signOutAction}><button type="submit" className="hover:text-foreground">Se déconnecter</button></form>
        </div>
      </header>
      <main className="mx-auto max-w-6xl p-4 md:p-6">{children}</main>
    </div>
  );
}
