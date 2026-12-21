import { exigerConsole } from "@/lib/console/garde";
import { PageHeader } from "@/components/page-header";
import { FormulaireConsole } from "@/components/console/formulaire";
import { CIBLE_PLATEFORME, lireBoite } from "@/lib/courriel/boite";
import { deconnecterBoitePlateforme, testerBoitePlateforme } from "./actions";

export const dynamic = "force-dynamic";

// Actions serveur sans argument : le formulaire leur passe un FormData qu'elles ignorent.
type ActionFormulaire = (fd: FormData) => Promise<{ ok: boolean; error?: string }>;

/**
 * Boîte courriel de la PLATEFORME (Battlefield) : invitations des propriétaires, courriels système. Envoi seulement
 * (gmail.send). Non connectée : ces courriels partent encore de la boîte de l'opératrice (comportement d'avant).
 */
export default async function ConsoleCourriel({ searchParams }: { searchParams: { success?: string; error?: string } }) {
  await exigerConsole();
  const boite = await lireBoite(CIBLE_PLATEFORME);
  return (
    <div className="max-w-2xl space-y-6">
      <PageHeader eyebrow="Console de la plateforme" title="Courriel de la plateforme" description="Boîte qui envoie les invitations et les courriels système de Battlefield (envoi seulement)." />
      {searchParams.success && <p className="rounded-md border border-success/40 bg-success/10 p-3 text-sm">Boîte connectée.</p>}
      {searchParams.error && <p className="rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm">{searchParams.error}</p>}
      {boite ? (
        <section className="space-y-3 text-sm">
          <p>Connectée : <strong>{boite.email ?? "adresse inconnue"}</strong></p>
          <div className="flex flex-wrap gap-2">
            <FormulaireConsole action={testerBoitePlateforme as unknown as ActionFormulaire} bouton="Envoyer un courriel de test (à moi)" succes="Courriel de test envoyé" variante="outline" />
            <FormulaireConsole action={deconnecterBoitePlateforme as unknown as ActionFormulaire} bouton="Déconnecter" succes="Boîte déconnectée" variante="destructive" confirmer="Déconnecter la boîte de la plateforme ? Les invitations repartiront de la boîte de l'opératrice." />
          </div>
        </section>
      ) : (
        <section className="space-y-3 text-sm">
          <p>Aucune boîte connectée : les invitations partent encore de la boîte de l&apos;opératrice, avec le nom « Battlefield ».</p>
          <a className="inline-flex h-9 items-center rounded-md bg-primary px-4 text-primary-foreground" href={`/api/auth/gmail?cible=${CIBLE_PLATEFORME}`}>
            Connecter la boîte Gmail de la plateforme
          </a>
          <p className="text-xs text-muted-foreground">Connectez-vous à Google avec la boîte de la plateforme (ex. info@example.com), pas celle d&apos;une entreprise.</p>
        </section>
      )}
    </div>
  );
}
