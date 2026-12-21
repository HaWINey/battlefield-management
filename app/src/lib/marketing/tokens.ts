/**
 * Stockage des jetons OAuth des plateformes publicitaires (Meta, Google Ads)
 * dans AppSetting — même patron que lib/gmail.ts.
 */

import { reglagesOrg } from "@/lib/reglages";

export type AdTokenPlatform = "meta" | "googleads";

export interface MetaTokens {
  access_token: string;
  /** Epoch ms d'expiration du jeton longue durée (~60 jours). */
  expires_at: number | null;
  ad_account_id?: string;
  user_name?: string;
  /** Page Facebook liée (Lead Ads) : id, nom, jeton de page (dérivé du jeton utilisateur). */
  page_id?: string;
  page_name?: string;
  page_access_token?: string;
  /** Abonnement webhook « leadgen » de l'app sur la Page — fait à la connexion. */
  page_subscribed?: boolean;
  /** Permissions réellement accordées par l'utilisateur à la connexion. */
  granted_scopes?: string[];
}

export interface GoogleAdsTokens {
  access_token: string;
  refresh_token: string;
  expiry_date: number;
  customer_id?: string;
  email?: string;
}

function keyFor(platform: AdTokenPlatform): string {
  return `marketing:${platform}:tokens`;
}

export async function getAdTokens<T>(platform: AdTokenPlatform): Promise<T | null> {
  const setting = await (await reglagesOrg()).lire(keyFor(platform));
  if (setting === null) return null;
  try {
    return JSON.parse(setting) as T;
  } catch {
    return null;
  }
}

export async function saveAdTokens(platform: AdTokenPlatform, tokens: unknown): Promise<void> {
  const key = keyFor(platform);
  const value = JSON.stringify(tokens);
  await (await reglagesOrg()).ecrire(key, value);
}
