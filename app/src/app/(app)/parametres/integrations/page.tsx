import { requireRole } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { getOrgId } from "@/lib/organisation/contexte";
import { estOrganisationOperatrice } from "@/lib/organisation/integrations";
import { etatsIntegrations } from "@/lib/integrations/coffre";
import { SERVICES } from "@/lib/integrations/champs";
import { CarteIntegration } from "./carte";
import { CartePub, type LiaisonEcran } from "./carte-pub";
import { liaisonsDe } from "@/lib/integrations/liaisons-pub-db";
import { configPartenaire, DESCRIPTION_TYPE } from "@/lib/integrations/liaisons-pub";
import { EspacePostiz } from "./espace-postiz";
import { etatEspacePostiz } from "@/lib/postiz/espace";
import { prisma } from "@/lib/prisma";
import { ConnecteurClaude, type MembreConnecteur } from "./connecteur-claude";
import { CanauxEntrants } from "./canaux-entrants";
import { canauxDe } from "@/lib/organisation/canaux-console";

export const dynamic = "force-dynamic";
export const metadata = { title: "Intégrations" };

/**
 * Paramètres → Intégrations (lot I0) : une carte par service, pour l'organisation ACTIVE. Aucun secret n'est envoyé
 * au navigateur (aperçu masqué seulement). Opératrice (Exemple) : intégrations du serveur, lecture seule.
 */
/** Administrateurs de la compagnie (seuls à pouvoir relier Claude) et leur dernière révocation du connecteur. */
async function membresConnecteur(orgId: string, moi: string): Promise<MembreConnecteur[]> {
  const ms = await prisma.membership.findMany({
    where: { organizationId: orgId, actif: true, role: { in: ["ADMIN", "SUPERADMIN"] } },
    select: { userId: true, mcpRevoqueLe: true, user: { select: { name: true, email: true } } },
    orderBy: { createdAt: "asc" },
  });
  return ms.map((m) => ({ id: m.userId, nom: m.user.name ?? m.user.email ?? "Compte", moi: m.userId === moi, revoqueLe: m.mcpRevoqueLe?.toISOString() ?? null }));
}

export default async function IntegrationsPage() {
  const user = await requireRole("ADMIN");
  const orgId = await getOrgId();
  const connecteur = <ConnecteurClaude membres={await membresConnecteur(orgId, user.id)} />;
  if (await estOrganisationOperatrice(orgId)) {
    return (
      <div className="space-y-6">
        <PageHeader title="Intégrations" description="Comptes externes de l'entreprise : réseaux sociaux, messages, textos, publicités." />
        <div className="rounded-lg border bg-card p-6 text-sm">
          <p className="font-medium">Intégrations gérées par la plateforme (configuration du serveur).</p>
          <p className="mt-1 text-muted-foreground">Rien à saisir ici : Postiz, ChatbotX, Twilio, Meta et Google Ads utilisent les identifiants du serveur.</p>
        </div>
        <CanauxEntrants canaux={await canauxDe(orgId)} operatrice />
        {connecteur}
      </div>
    );
  }
  const [etats, liaisons, postiz] = await Promise.all([etatsIntegrations(orgId, SERVICES.map((s) => s.nom)), liaisonsDe(orgId), etatEspacePostiz(orgId)]);
  // Liaisons pub (accès partenaire) : seulement les champs utiles à l'écran — jamais la ressource d'invitation.
  const ecran: LiaisonEcran[] = liaisons.map((l) => ({
    id: l.id,
    type: l.type,
    numero: l.numero,
    etat: l.etat,
    nomCompte: l.nomCompte,
    motif: l.motif,
    testLe: l.testLe?.toISOString() ?? null,
    testOk: l.testOk,
    testMessage: l.testMessage,
    leadgenAbonne: l.leadgenAbonne,
  }));
  const config = configPartenaire(process.env);
  // Lot I2 : fiche de l'espace créé par la plateforme — seulement courriel et dates (aucune clé, aucun identifiant Postiz).
  const espace = postiz.fiche
    ? { courriel: postiz.fiche.courriel, creeLe: postiz.fiche.creeLe, compteExistant: postiz.fiche.compteExistant, motDePasseReinitialiseLe: postiz.fiche.motDePasseReinitialiseLe ?? null }
    : null;
  return (
    <div className="space-y-6">
      <PageHeader
        title="Intégrations"
        description="Connectez les comptes de votre entreprise. Les clés sont chiffrées ; elles ne sont jamais réaffichées en entier."
      />
      <div className="grid gap-4 lg:grid-cols-2">
        {SERVICES.map((s, i) =>
          s.nom === "meta" || s.nom === "google_ads" ? (
            <CartePub key={s.nom} service={s} plateforme={s.nom} config={config} liaisons={ecran.filter((l) => DESCRIPTION_TYPE[l.type].plateforme === s.nom)} />
          ) : (
            <CarteIntegration
              key={s.nom}
              service={s}
              etat={etats[i]}
              saisieRepliee={s.nom === "postiz" && !!espace}
              avant={s.nom === "postiz" ? <EspacePostiz espace={espace} urlPublique={postiz.urlPublique} configuree={postiz.configuree} disponible={postiz.disponible} /> : undefined}
            />
          ),
        )}
      </div>
      <CanauxEntrants canaux={await canauxDe(orgId)} operatrice={false} />
      {connecteur}
    </div>
  );
}
