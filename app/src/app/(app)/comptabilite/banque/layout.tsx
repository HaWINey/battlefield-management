import { GardeFonction } from "@/components/acces/garde-fonction";
import { accesBanqueCourant, MESSAGE_FINANCES_PRIVEES } from "@/lib/finances-privees/verrou";

/**
 * Module 13 R6 : section gardée par la fonction « banque » (lib/acces/fonctions.ts).
 * Plan 20 : chez Exemple, la banque est réservée à Alex Admin (lib/finances-privees).
 */
export default async function Layout({ children }: { children: React.ReactNode }) {
  if (!(await accesBanqueCourant())) {
    return (
      <div data-finances-privees className="mx-auto max-w-lg space-y-2 py-16 text-center">
        <h1 className="text-lg font-medium">Section privée</h1>
        <p className="text-sm text-muted-foreground">{MESSAGE_FINANCES_PRIVEES}</p>
      </div>
    );
  }
  return <GardeFonction cle="banque">{children}</GardeFonction>;
}
