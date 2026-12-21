import { ORG_OPERATEUR_ID } from "./parametres";
import { lireIntegration } from "@/lib/integrations/coffre";
import { numerosPubDe } from "@/lib/integrations/liaisons-pub-db";

/**
 * Intégrations par organisation (étape 7 R9, T7.10). Inventaire complet : docs/plan/DECISIONS.md, lot 6.
 *
 * Les identifiants en VARIABLES D'ENVIRONNEMENT (.env) sont ceux de l'organisation OPÉRATRICE (Exemple) :
 * Twilio, Meta (pixel, CAPI, jeton système, page, compte pub), Google Ads, Postiz, ChatbotX.
 * integrationDe(orgId, nom) renvoie cette configuration pour l'opératrice (INCHANGÉ) ; pour toute autre organisation,
 * SA configuration rangée chiffrée dans le coffre (lib/integrations/coffre.ts, lot I0, page /parametres/integrations),
 * sinon null. Seuls les services de INTEGRATIONS_PAR_COFFRE sont lus dans le coffre : leurs appelants utilisent la
 * configuration RENVOYÉE (jamais process.env).
 * Meta et Google Ads (lots I3 / I4, ACCÈS PARTENAIRE, lib/integrations/liaisons-pub.ts) : pour une autre organisation,
 * identifiants de la PLATEFORME (.env : app Meta + jeton système, client OAuth + MCC Google) + les numéros de SES
 * liaisons ACTIVE (approuvées par l'opératrice), jamais ceux de Exemple ; aucune liaison active → null. `acces:
 * "partenaire"` le signale aux appelants (Google : jeton OAuth de la plateforme). Ces configurations restent côté
 * serveur : rien n'en est montré à l'entreprise.
 * Les jetons rangés en AppSetting suivent le lot 6 (par organisation : marketing:<plateforme>:tokens ;
 * Gmail : boîte PAR organisation, lib/courriel/boite.ts — opératrice gmail:tokens, autres gmail:boite chiffrée). Les appelants qui reçoivent null n'appellent RIEN
 * (pas d'envoi, pas de lecture des comptes de Exemple).
 */
export interface ConfigsIntegration {
  twilio: { sid?: string; token?: string; from?: string; webhookUrl?: string };
  meta: {
    appId?: string; appSecret?: string; systemUserToken?: string; adAccountId?: string; pageId?: string;
    pixelId?: string; capiToken?: string; capiTestCode?: string; webhookVerifyToken?: string;
    /** Autre organisation : lue par l'accès partenaire de la plateforme (jeton système, ses numéros seulement). */
    acces?: "partenaire";
  };
  google_ads: {
    clientId?: string; clientSecret?: string; customerId?: string; loginCustomerId?: string; developerToken?: string;
    /** Autre organisation : compte lié sous le MCC, lu avec le jeton OAuth de la plateforme. */
    acces?: "partenaire";
  };
  postiz: { apiUrl?: string; apiKey?: string; publicUrl?: string };
  chatbotx: { apiUrl?: string; apiKey?: string; publicUrl?: string };
}
export type NomIntegration = keyof ConfigsIntegration;

const env = (n: string): string | undefined => process.env[n] || undefined;

const LECTEURS: { [K in NomIntegration]: () => ConfigsIntegration[K] } = {
  twilio: () => ({ sid: env("TWILIO_ACCOUNT_SID"), token: env("TWILIO_AUTH_TOKEN"), from: env("TWILIO_FROM_NUMBER"), webhookUrl: env("TWILIO_WEBHOOK_URL") }),
  meta: () => ({
    appId: env("META_APP_ID"), appSecret: env("META_APP_SECRET"), systemUserToken: env("META_SYSTEM_USER_TOKEN"),
    adAccountId: env("META_AD_ACCOUNT_ID"), pageId: env("META_PAGE_ID"), pixelId: env("META_PIXEL_ID"),
    capiToken: env("META_CAPI_TOKEN"), capiTestCode: env("META_CAPI_TEST_CODE"), webhookVerifyToken: env("META_WEBHOOK_VERIFY_TOKEN"),
  }),
  google_ads: () => ({
    clientId: env("GOOGLE_ADS_CLIENT_ID") ?? env("GOOGLE_CLIENT_ID"), clientSecret: env("GOOGLE_ADS_CLIENT_SECRET") ?? env("GOOGLE_CLIENT_SECRET"),
    customerId: env("GOOGLE_ADS_CUSTOMER_ID"), loginCustomerId: env("GOOGLE_ADS_LOGIN_CUSTOMER_ID"), developerToken: env("GOOGLE_ADS_DEVELOPER_TOKEN"),
  }),
  postiz: () => ({ apiUrl: env("POSTIZ_API_URL"), apiKey: env("POSTIZ_API_KEY"), publicUrl: env("POSTIZ_PUBLIC_URL") }),
  chatbotx: () => ({ apiUrl: env("CHATBOTX_API_URL"), apiKey: env("CHATBOTX_API_KEY"), publicUrl: env("CHATBOTX_PUBLIC_URL") }),
};

/** Services qu'une autre organisation peut configurer elle-même (coffre). */
export const INTEGRATIONS_PAR_COFFRE: readonly NomIntegration[] = ["twilio", "postiz", "chatbotx"];

/** L'organisation est-elle l'opératrice (Exemple) ? Les modules propres à Exemple ne tournent que pour elle (module 13 R1). */
export async function estOrganisationOperatrice(orgId: string): Promise<boolean> {
  return orgId === ORG_OPERATEUR_ID;
}

/** Configuration de l'intégration pour cette organisation ; null = l'organisation ne l'a pas. */
export async function integrationDe<K extends NomIntegration>(orgId: string, nom: K): Promise<ConfigsIntegration[K] | null> {
  if (await estOrganisationOperatrice(orgId)) return LECTEURS[nom]();
  if (nom === "meta" || nom === "google_ads") return (await configPartenaire(orgId, nom)) as ConfigsIntegration[K] | null;
  if (!INTEGRATIONS_PAR_COFFRE.includes(nom)) return null;
  return lireIntegration(orgId, nom);
}

/**
 * Meta / Google Ads d'une autre organisation par accès partenaire : identifiants de la plateforme + numéros de SES
 * liaisons ACTIVE. Champ absent = rien d'approuvé pour ce type (l'appelant ne lit rien, jamais .env à la place).
 */
async function configPartenaire(orgId: string, nom: "meta" | "google_ads"): Promise<ConfigsIntegration["meta"] | ConfigsIntegration["google_ads"] | null> {
  const n = await numerosPubDe(orgId);
  if (nom === "google_ads") {
    const p = LECTEURS.google_ads();
    if (!n.googleCustomerId || !p.loginCustomerId || !p.clientId || !p.clientSecret) return null;
    return { clientId: p.clientId, clientSecret: p.clientSecret, developerToken: p.developerToken, loginCustomerId: p.loginCustomerId, customerId: n.googleCustomerId, acces: "partenaire" };
  }
  const p = LECTEURS.meta();
  if (!(n.metaAdAccountId || n.metaPageId || n.metaPixelId) || !p.systemUserToken) return null;
  return {
    appId: p.appId,
    appSecret: p.appSecret,
    systemUserToken: p.systemUserToken,
    adAccountId: n.metaAdAccountId,
    pageId: n.metaPageId,
    pixelId: n.metaPixelId,
    acces: "partenaire",
  };
}

export class IntegrationAbsente extends Error {
  constructor(nom: NomIntegration, orgId: string) {
    super(`Intégration « ${nom} » non configurée pour cette entreprise (${orgId}).`);
    this.name = "IntegrationAbsente";
  }
}

/** Comme integrationDe, mais lève IntegrationAbsente (envois : jamais par le compte d'une autre entreprise). */
export async function exigerIntegration<K extends NomIntegration>(orgId: string, nom: K): Promise<ConfigsIntegration[K]> {
  const c = await integrationDe(orgId, nom);
  if (!c) throw new IntegrationAbsente(nom, orgId);
  return c;
}
