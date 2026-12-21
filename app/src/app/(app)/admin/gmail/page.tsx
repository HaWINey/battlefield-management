import { requireRole } from "@/lib/session";
import { getTokens } from "@/lib/gmail";
import { getOrgId } from "@/lib/organisation/contexte";
import { estOperatrice } from "@/lib/courriel/boite";
import { deconnecterBoite, testerBoite } from "./actions";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getIdentite } from "@/lib/organisation/parametres";

export const dynamic = "force-dynamic";

// Actions gardées (rôle ADMIN, organisation active) : app/(app)/admin/gmail/actions.ts.
async function disconnectGmailAction() {
  "use server";
  await deconnecterBoite();
}

async function sendTestEmailAction() {
  "use server";
  await testerBoite();
}

interface PageProps {
  searchParams: Promise<{ success?: string; error?: string }>;
}

export default async function GmailAdminPage({ searchParams }: PageProps) {
  await requireRole("ADMIN");
  const params = await searchParams;
  // Boîte de l'organisation ACTIVE : Exemple = boîte de toujours (gmail:tokens) ; autre entreprise = la sienne (chiffrée).
  const orgId = await getOrgId();
  const operatrice = estOperatrice(orgId);
  const tokens = await getTokens(orgId);
  const isConnected = !!tokens;
  const { courriel } = await getIdentite(orgId);
  const boite = courriel ?? "de l'entreprise";

  return (
    <div>
      <PageHeader
        title="Gmail"
        description={`Connexion Gmail pour l'envoi de courriels et la surveillance de la boîte ${boite}`}
      />

      {params.success && (
        <div className="mb-4 rounded-md border border-success-bord bg-success-doux px-4 py-3 text-sm text-success">
          Compte Gmail connecté avec succès.
        </div>
      )}
      {params.error && (
        <div className="mb-4 rounded-md border border-destructive-bord bg-destructive-doux px-4 py-3 text-sm text-destructive">
          Erreur : {params.error}
        </div>
      )}

      <div className="rounded-lg border bg-card p-6">
        <div className="flex items-center justify-between">
          <div>
            <p className="font-medium">Statut de connexion</p>
            {isConnected ? (
              <p className="mt-1 text-sm text-muted-foreground">
                Connecté en tant que{" "}
                <span className="font-mono">{tokens.email ?? "compte inconnu"}</span>
              </p>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">
                Aucun compte Gmail autorisé.
              </p>
            )}
          </div>
          {isConnected ? (
            <Badge variant="success">Connecté</Badge>
          ) : (
            <Badge variant="muted">Non connecté</Badge>
          )}
        </div>

        <div className="mt-6 flex flex-wrap gap-3">
          {!isConnected && (
            <a href="/api/auth/gmail">
              <Button>{operatrice ? "Autoriser Gmail" : "Connecter ma boîte Gmail"}</Button>
            </a>
          )}

          {isConnected && (
            <>
              <form action={sendTestEmailAction}>
                <Button type="submit" variant="outline">
                  Tester l&apos;envoi
                </Button>
              </form>

              <form action={disconnectGmailAction}>
                <Button type="submit" variant="destructive">
                  Déconnecter
                </Button>
              </form>

              <a href="/api/auth/gmail">
                <Button variant="outline">Reconnecter</Button>
              </a>
            </>
          )}
        </div>
      </div>

      {operatrice ? (
        <div className="mt-6 rounded-lg border bg-card p-6">
          <h3 className="font-medium">À propos de cette intégration</h3>
          <ul className="mt-3 space-y-1 text-sm text-muted-foreground">
            <li>• Les factures envoyées par le CRM seront expédiées via {courriel ?? "la boîte Gmail connectée"}</li>
            <li>• Les nouvelles demandes de contact reçues dans la boîte Gmail seront importées automatiquement comme leads</li>
            <li>• Le worker Gmail est appelé par n8n toutes les quelques minutes</li>
          </ul>
        </div>
      ) : (
        <div className="mt-6 rounded-lg border bg-card p-6">
          <h3 className="font-medium">À propos de cette intégration</h3>
          <ul className="mt-3 space-y-1 text-sm text-muted-foreground">
            <li>• Les courriels du CRM (soumissions, factures, rappels, campagnes) partent de la boîte Gmail connectée ici</li>
            <li>• Sans boîte connectée, aucun courriel n&apos;est envoyé au nom de votre entreprise</li>
            <li>• Les réponses à vos demandes de prix sont lues dans cette boîte (rien n&apos;est marqué comme lu)</li>
            <li>• Déconnecter arrête aussitôt les envois et la lecture ; vous pouvez reconnecter en tout temps</li>
            <li>• Si Google affiche « Accès bloqué » ou si la connexion expire, contactez le soutien Battlefield</li>
          </ul>
        </div>
      )}
    </div>
  );
}
