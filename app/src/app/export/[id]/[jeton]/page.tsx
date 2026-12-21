import { NOM_PLATEFORME } from "@/lib/organisation/invitation-courriel";
import { verifierJetonExport } from "@/lib/organisation/export";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const dynamic = "force-dynamic";
export const metadata = { title: "Export de vos données", robots: { index: false, follow: false } };

const ERREURS: Record<string, string> = {
  lien: "Ce lien n'est plus valide (expiré ou export retiré). Communiquez avec le soutien de Battlefield.",
  identifiants: "Courriel ou mot de passe invalide.",
  code: "Entrez le code de votre application d'authentification (ou un code de secours).",
  "code-invalide": "Code de vérification invalide.",
  essais: "Trop d'essais. Attendez une minute, puis réessayez.",
};

/**
 * Téléchargement de l'export complet d'une entreprise par son propriétaire (module 13 R17) : page de la PLATEFORME,
 * sans session ; le formulaire envoie à /api/public/export/<id> (mot de passe et 2FA redemandés, lien lié au compte).
 */
export default function PageExport({ params, searchParams }: { params: { id: string; jeton: string }; searchParams?: { erreur?: string } }) {
  const jeton = decodeURIComponent(params.jeton);
  const valide = !!verifierJetonExport(params.id, jeton);
  const erreur = searchParams?.erreur ? ERREURS[searchParams.erreur] : undefined;
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-4 py-10">
      <div className="mb-6 font-semibold">{NOM_PLATEFORME}</div>
      {valide ? (
        <form method="post" action={`/api/public/export/${encodeURIComponent(params.id)}`} className="space-y-3 rounded-lg border bg-card p-5" data-export-formulaire="">
          <h1 className="text-lg font-semibold">Export de vos données</h1>
          <p className="text-sm text-muted-foreground">Pour télécharger le fichier ZIP, confirmez votre identité (compte administrateur de l&apos;entreprise).</p>
          <input type="hidden" name="jeton" value={jeton} />
          <div className="space-y-1"><Label htmlFor="courriel">Courriel</Label><Input id="courriel" name="courriel" type="email" required autoComplete="username" /></div>
          <div className="space-y-1"><Label htmlFor="motDePasse">Mot de passe</Label><Input id="motDePasse" name="motDePasse" type="password" required autoComplete="current-password" /></div>
          <div className="space-y-1"><Label htmlFor="code">Code de vérification (si activée)</Label><Input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" /></div>
          {erreur && <p className="text-sm font-medium text-destructive">{erreur}</p>}
          <Button type="submit" className="w-full">Télécharger</Button>
        </form>
      ) : (
        <div className="rounded-lg border bg-card p-5 text-sm" data-lien-invalide="">{ERREURS.lien}</div>
      )}
    </div>
  );
}
