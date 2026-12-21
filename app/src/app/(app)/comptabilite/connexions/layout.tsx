import { GardeFonction } from "@/components/acces/garde-fonction";
import { responsableCourant, MESSAGE_FINANCES_PRIVEES } from "@/lib/finances-privees/verrou";

/** Plan 20 : fonction « services_financiers » + l'administrateur désigné seulement (lib/finances-privees). */
export default async function Layout({ children }: { children: React.ReactNode }) {
  if (!(await responsableCourant())) {
    return (
      <div data-finances-privees className="mx-auto max-w-lg space-y-2 py-16 text-center">
        <h1 className="text-lg font-medium">Section privée</h1>
        <p className="text-sm text-muted-foreground">{MESSAGE_FINANCES_PRIVEES}</p>
      </div>
    );
  }
  return <GardeFonction cle="services_financiers">{children}</GardeFonction>;
}
