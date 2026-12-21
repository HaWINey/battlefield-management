import Link from "next/link";
import { requireUser } from "@/lib/session";
import { decisionPour } from "@/lib/console/garde";
import { signOutAction } from "@/lib/actions/auth";
import { Button } from "@/components/ui/button";

export const dynamic = "force-dynamic";

/** Accès à la console refusé pour une raison corrigeable (2FA à activer, session de plus de 8 h). Rien n'est révélé aux autres. */
export default async function AccesConsole() {
  const user = await requireUser();
  const { decision } = await decisionPour(user);
  if (decision === "refuse") {
    const { redirect } = await import("next/navigation");
    redirect(user.plateforme && !user.support ? "/api/session/fin?raison=acces" : "/dashboard");
  }
  return (
    <div className="mx-auto max-w-lg space-y-4 py-10 text-sm">
      <h1 className="text-lg font-medium">Console de la plateforme</h1>
      {decision === "ok" && <p>Accès permis. <Link className="underline" href="/admin">Ouvrir la console</Link></p>}
      {decision === "2fa" && <p>La validation en deux étapes doit être active. <Link className="underline" href="/securite">Activer la 2FA</Link></p>}
      {decision === "reconnexion" && (
        <>
          <p>La console exige une connexion de moins de 8 heures. Reconnectez-vous.</p>
          <form action={signOutAction}><Button type="submit" size="sm">Se reconnecter</Button></form>
        </>
      )}
    </div>
  );
}
