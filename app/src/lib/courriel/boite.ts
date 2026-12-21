import { journal } from "@/lib/journal";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import { reglagesDe, reglagesPlateforme } from "@/lib/reglages";
import { chiffrer, dechiffrer } from "@/lib/securite/chiffrement";

/**
 * Boîte courriel (Gmail par OAuth) PAR ORGANISATION — décision de l'admin du 2026-11-16 : chaque entreprise
 * connecte sa propre boîte. Inventaire des envois/lectures : docs/plan/DECISIONS.md, « Boîte courriel par organisation ».
 *
 *  - Organisation OPÉRATRICE (Exemple) : EXACTEMENT comme avant — jetons en clair dans AppSetting « gmail:tokens »
 *    de l'opératrice (clé de plateforme, lib/reglages.ts). Aucune reconnexion, même expéditeur.
 *  - Toute autre organisation : AppSetting « gmail:boite » de SON organisation, valeur CHIFFRÉE
 *    (AES-256-GCM, lib/securite/chiffrement.ts, APP_ENCRYPTION_KEY). Jamais lue pour une autre organisation
 *    (RLS + prismaPourOrg) ; « gmail:tokens » reste illisible hors de l'opératrice (verifierPortee).
 *
 * Une organisation non opératrice SANS boîte : tout envoi est REFUSÉ (BoiteCourrielAbsente) — jamais par la
 * boîte de Exemple. Seuls les courriels de la PLATEFORME (sendEmailPlateforme, lib/gmail.ts) partent de la boîte
 * de l'opératrice.
 */

export interface GmailTokens {
  access_token: string;
  refresh_token: string;
  expiry_date: number;
  email?: string;
}

/** Clé de la boîte de l'opératrice (inchangée, clé de plateforme). */
export const CLE_BOITE_OPERATRICE = "gmail:tokens";
/** Clé de la boîte d'une autre organisation (dans son organisation, valeur chiffrée). */
export const CLE_BOITE_ORG = "gmail:boite";

export const MESSAGE_BOITE_ABSENTE =
  "Connectez votre boîte courriel dans Réglages → Courriel : aucune boîte n'est connectée pour cette entreprise, rien n'a été envoyé.";

export class BoiteCourrielAbsente extends Error {
  readonly orgId: string;
  constructor(orgId: string) {
    super(MESSAGE_BOITE_ABSENTE);
    this.name = "BoiteCourrielAbsente";
    this.orgId = orgId;
  }
}

/** Erreur de configuration de l'entreprise (pas un bogue) : inutile de réessayer ni d'alerter l'admin. */
export const estBoiteAbsente = (e: unknown): boolean => e instanceof Error && e.name === "BoiteCourrielAbsente";

export const estOperatrice = (orgId: string): boolean => orgId === ORG_OPERATEUR_ID;

/**
 * Boîte de la PLATEFORME (Battlefield : invitations, courriels système) : pseudo-cible « plateforme », jetons CHIFFRÉS
 * dans les réglages de la plateforme. Connectée depuis la console (SUPER_ADMIN), envoi seulement (gmail.send).
 * Tant qu'elle n'est pas connectée, sendEmailPlateforme garde la boîte de l'opératrice (comportement d'avant).
 */
export const CIBLE_PLATEFORME = "plateforme";
export const CLE_BOITE_PLATEFORME = "gmail:plateforme";
export const estPlateforme = (cible: string): boolean => cible === CIBLE_PLATEFORME;

/** Jetons Gmail de l'organisation (null = aucune boîte connectée). */
export async function lireBoite(orgId: string): Promise<GmailTokens | null> {
  if (estPlateforme(orgId)) {
    const value = await reglagesPlateforme().lire(CLE_BOITE_PLATEFORME);
    if (value === null) return null;
    try {
      return JSON.parse(dechiffrer(value)) as GmailTokens;
    } catch (e) {
      journal.error("[courriel] boîte de la plateforme illisible (clé de chiffrement ?) :", (e as Error).message);
      return null;
    }
  }
  if (estOperatrice(orgId)) {
    const value = await reglagesPlateforme().lire(CLE_BOITE_OPERATRICE);
    if (value === null) return null;
    try {
      return JSON.parse(value) as GmailTokens;
    } catch {
      return null;
    }
  }
  const value = await reglagesDe(orgId).lire(CLE_BOITE_ORG);
  if (value === null) return null;
  try {
    return JSON.parse(dechiffrer(value)) as GmailTokens;
  } catch (e) {
    journal.error(`[courriel] boîte de ${orgId} illisible (clé de chiffrement ?) :`, (e as Error).message);
    return null;
  }
}

export async function enregistrerBoite(orgId: string, tokens: GmailTokens): Promise<void> {
  if (estPlateforme(orgId)) {
    await reglagesPlateforme().ecrire(CLE_BOITE_PLATEFORME, chiffrer(JSON.stringify(tokens)));
    return;
  }
  if (estOperatrice(orgId)) {
    await reglagesPlateforme().ecrire(CLE_BOITE_OPERATRICE, JSON.stringify(tokens));
    return;
  }
  await reglagesDe(orgId).ecrire(CLE_BOITE_ORG, chiffrer(JSON.stringify(tokens)));
}

export async function supprimerBoite(orgId: string): Promise<void> {
  if (estPlateforme(orgId)) return void (await reglagesPlateforme().supprimer(CLE_BOITE_PLATEFORME));
  if (estOperatrice(orgId)) await reglagesPlateforme().supprimer(CLE_BOITE_OPERATRICE);
  else await reglagesDe(orgId).supprimer(CLE_BOITE_ORG);
}

export async function boiteConnectee(orgId: string): Promise<boolean> {
  return (await lireBoite(orgId)) !== null;
}

/**
 * Lectures GÉNÉRIQUES de la boîte (tâches périodiques) : fn une fois par organisation active qui a une boîte
 * connectée, dans son contexte (avecOrganisation). L'opératrice passe toujours (comme avant : sans jetons,
 * son erreur habituelle remonte). Quota Gmail : par boîte (chaque organisation lit SA boîte).
 */
export async function sommeParBoite(fn: () => Promise<number>): Promise<number> {
  const { sommeParOrganisation } = await import("@/lib/organisation/taches");
  return sommeParOrganisation({}, async (orgId) => (estOperatrice(orgId) || (await boiteConnectee(orgId)) ? fn() : 0));
}
