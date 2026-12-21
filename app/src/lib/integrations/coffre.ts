import { journal } from "@/lib/journal";
import { reglagesDe } from "@/lib/reglages";
import { chiffrer, dechiffrer } from "@/lib/securite/chiffrement";
import type { ConfigsIntegration, NomIntegration } from "@/lib/organisation/integrations";
import { apercuConfig } from "./champs";

/**
 * Coffre des intégrations PAR ORGANISATION (lot I0, docs : chantiers/integrations/PLAN-INTEGRATIONS.md).
 * Même patron que la boîte Gmail par organisation (lib/courriel/boite.ts) :
 *  - AppSetting « integration:<nom> » DANS l'organisation (RLS + prismaPourOrg via reglagesDe) ;
 *  - la configuration est CHIFFRÉE (AES-256-GCM, lib/securite/chiffrement.ts, APP_ENCRYPTION_KEY) ;
 *  - autour, en clair : date de mise à jour, auteur, dernier test (aucun secret).
 * Rien ici ne renvoie de secret à l'écran : la page passe par etatIntegration (aperçu masqué, 4 derniers caractères).
 * L'opératrice (Exemple) n'utilise PAS le coffre : ses identifiants restent dans .env (integrationDe).
 */

export const PREFIXE_INTEGRATION = "integration:";
export const cleIntegration = (nom: NomIntegration): string => `${PREFIXE_INTEGRATION}${nom}`;

export interface AuteurIntegration {
  id: string;
  nom?: string | null;
}

export interface ResultatTest {
  le: string;
  ok: boolean;
  message: string;
}

interface Enveloppe {
  v: 1;
  chiffre: string;
  majLe: string;
  parId: string | null;
  parNom: string | null;
  test?: ResultatTest | null;
}

export interface EtatIntegration {
  nom: NomIntegration;
  configuree: boolean;
  majLe: string | null;
  parNom: string | null;
  dernierTest: ResultatTest | null;
  /** Aperçu par champ (secret masqué) ; vide si non demandé ou illisible. */
  apercu: Record<string, string>;
  /** Enregistrée mais indéchiffrable (clé de chiffrement changée ?) : à ressaisir. */
  illisible: boolean;
}

function lireEnveloppe(valeur: string | null): Enveloppe | null {
  if (!valeur) return null;
  try {
    const e = JSON.parse(valeur) as Enveloppe;
    return e && e.v === 1 && typeof e.chiffre === "string" ? e : null;
  } catch {
    return null;
  }
}

/** Configuration déchiffrée (null = rien d'enregistré ou illisible). Serveur seulement : jamais vers l'écran. */
export async function lireIntegration<K extends NomIntegration>(orgId: string, nom: K): Promise<ConfigsIntegration[K] | null> {
  const env = lireEnveloppe(await reglagesDe(orgId).lire(cleIntegration(nom)));
  if (!env) return null;
  try {
    return JSON.parse(dechiffrer(env.chiffre)) as ConfigsIntegration[K];
  } catch (e) {
    journal.error(`[integrations] ${nom} de ${orgId} illisible (clé de chiffrement ?) :`, (e as Error).message);
    return null;
  }
}

export async function enregistrerIntegration<K extends NomIntegration>(
  orgId: string,
  nom: K,
  config: ConfigsIntegration[K],
  par: AuteurIntegration | null,
): Promise<void> {
  const env: Enveloppe = {
    v: 1,
    chiffre: chiffrer(JSON.stringify(config)),
    majLe: new Date().toISOString(),
    parId: par?.id ?? null,
    parNom: par?.nom ?? null,
    test: null, // nouvelle configuration : l'ancien test ne vaut plus
  };
  await reglagesDe(orgId).ecrire(cleIntegration(nom), JSON.stringify(env));
}

/** Retire la configuration ; true = il y en avait une. */
export async function supprimerIntegration(orgId: string, nom: NomIntegration): Promise<boolean> {
  const r = reglagesDe(orgId);
  const avait = (await r.lire(cleIntegration(nom))) !== null;
  if (avait) await r.supprimer(cleIntegration(nom));
  return avait;
}

/** Garde le résultat du dernier test (message sans secret, borné). */
export async function noterTest(orgId: string, nom: NomIntegration, ok: boolean, message: string): Promise<void> {
  const r = reglagesDe(orgId);
  const env = lireEnveloppe(await r.lire(cleIntegration(nom)));
  if (!env) return;
  env.test = { le: new Date().toISOString(), ok, message: message.slice(0, 300) };
  await r.ecrire(cleIntegration(nom), JSON.stringify(env));
}

/**
 * État d'une intégration pour l'écran : configurée, quand, par qui, dernier test, aperçu masqué.
 * `apercu: false` (console de la plateforme) : rien n'est déchiffré.
 */
export async function etatIntegration(orgId: string, nom: NomIntegration, opts: { apercu?: boolean } = {}): Promise<EtatIntegration> {
  const env = lireEnveloppe(await reglagesDe(orgId).lire(cleIntegration(nom)));
  const base: EtatIntegration = {
    nom,
    configuree: !!env,
    majLe: env?.majLe ?? null,
    parNom: env?.parNom ?? null,
    dernierTest: env?.test ?? null,
    apercu: {},
    illisible: false,
  };
  if (!env || opts.apercu === false) return base;
  try {
    base.apercu = apercuConfig(nom, JSON.parse(dechiffrer(env.chiffre)) as Record<string, unknown>);
  } catch {
    base.illisible = true;
  }
  return base;
}

export async function etatsIntegrations(orgId: string, noms: NomIntegration[], opts: { apercu?: boolean } = {}): Promise<EtatIntegration[]> {
  return Promise.all(noms.map((n) => etatIntegration(orgId, n, opts)));
}
