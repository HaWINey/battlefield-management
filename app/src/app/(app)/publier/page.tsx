import { requireRole } from "@/lib/session";
import { retourSection } from "@/lib/nav";
import { CadrePlein, type AppIntegree } from "@/components/cadre-plein";
import { getOrgId } from "@/lib/organisation/contexte";
import { integrationDe } from "@/lib/organisation/integrations";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import { PageHeader } from "@/components/page-header";
import { POSTIZ_URL_PUBLIQUE } from "@/lib/postiz/espace-pur";

export const dynamic = "force-dynamic";

/**
 * Publier & chatbot (section Marketing & analyse) — deux apps auto-hébergées en onglets :
 *  - Publier : l'instance Postiz auto-hébergée (POSTIZ_PUBLIC_URL)
 *    (Facebook, Instagram, TikTok, LinkedIn : publier, planifier, calendrier) ;
 *  - Chatbot : l'instance ChatbotX auto-hébergée (CHATBOTX_PUBLIC_URL)
 *    (réponses automatiques Messenger / Instagram, boîte de réception).
 * Les deux sont sur des sous-domaines du CRM (même site) pour que leur session tienne dans le cadre.
 * ?vue=chatbot ouvre directement l'onglet Chatbot.
 * Lot I2 : une autre organisation n'ouvre QUE ses propres espaces (coffre) — jamais l'adresse par défaut, qui est
 * celle de Exemple. Sans espace Postiz : message (le menu masque déjà la page) ; sans ChatbotX : pas d'onglet Chatbot.
 */
export default async function PublierPage({ searchParams }: { searchParams?: { vue?: string } }) {
  const user = await requireRole("ADMIN", "OFFICE");
  const sansSlash = (u: string) => u.replace(/\/$/, "");
  // Opératrice : URL du .env (comme avant) ; autre organisation : celle de SON intégration (lot I0), sinon défaut.
  const orgId = await getOrgId();
  const [postiz, chatbotx] = await Promise.all([integrationDe(orgId, "postiz"), integrationDe(orgId, "chatbotx")]);
  const operatrice = orgId === ORG_OPERATEUR_ID;
  if (!operatrice && !postiz?.apiKey) {
    return (
      <div className="space-y-6" data-publier-sans-espace="">
        <PageHeader title="Publier" description="Réseaux sociaux de votre entreprise (Postiz)." />
        <div className="rounded-lg border bg-card p-6 text-sm">
          <p className="font-medium">Votre espace Postiz n&apos;est pas encore configuré.</p>
          <p className="mt-1 text-muted-foreground">Demandez sa création au soutien de la plateforme, ou voyez Réglages → Intégrations.</p>
        </div>
      </div>
    );
  }
  const apps: AppIntegree[] = [
    {
      cle: "publier",
      titre: "Publier",
      sousTitre: "Facebook · Instagram · TikTok · LinkedIn — publier, planifier, calendrier",
      url: sansSlash(postiz?.publicUrl || POSTIZ_URL_PUBLIQUE),
      icone: "publier",
    },
    {
      cle: "chatbot",
      titre: "Chatbot",
      sousTitre: "Messenger · Instagram — réponses automatiques et boîte de réception",
      url: sansSlash(chatbotx?.publicUrl || ""),
      icone: "chatbot",
    },
  ].filter((a) => a.cle !== "chatbot" || !!chatbotx?.publicUrl) as AppIntegree[];
  return <CadrePlein apps={apps} initiale={searchParams?.vue ?? "publier"} retour={retourSection(user.role, "/publier")} />;
}
