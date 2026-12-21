import type { TypeLiaisonPub } from "@prisma/client";
import { envoiBloque } from "@/lib/environnement";
import { accesGooglePlateforme, gaql, mutateGoogle, type AccesGoogleAds } from "@/lib/marketing/google-ads";
import type { StatutLienGoogle } from "./liaisons-pub";

/**
 * Appels Google Ads / Meta des liaisons pub (lots I4 / I3) avec les accès de la PLATEFORME (MCC + jeton OAuth de la
 * plateforme ; jeton d'utilisateur système Meta). Appelés seulement pour une liaison APPROUVÉE par l'opératrice
 * (console) ou ACTIVE (test de l'entreprise) : jamais à la demande. Lecture, sauf :
 *  - inviterGoogle / annulerInvitationGoogle : invitation du MCC (CustomerClientLinkService), console seulement ;
 *  - abonnerPageLeadAds : abonnement « leadgen » de l'app sur la page, console seulement.
 * Hors production, ces écritures sont BLOQUÉES (envoiBloque). Les messages renvoyés ne contiennent jamais de secret.
 */

import { GRAPH } from "@/lib/marketing/meta-graph";
const DELAI = 20_000;

export interface VerdictAcces {
  ok: boolean;
  message: string;
  nomCompte?: string | null;
  proprietaire?: string | null;
  /** Page Meta : l'app reçoit-elle les Lead Ads (« leadgen ») ? null = inconnu. */
  leadgenAbonne?: boolean | null;
}

/** Raccourcit un message d'erreur d'API (sans jeton : les URL avec access_token ne sont jamais recopiées). */
const propre = (m: string) => m.replace(/access_token=[^&\s"]+/g, "access_token=•••").slice(0, 240);

// ── Google Ads ────────────────────────────────────────────────────────────────

interface LigneLien {
  customerClientLink?: { clientCustomer?: string; status?: StatutLienGoogle; resourceName?: string; managerLinkId?: string };
}

/** Statut du lien MCC → compte client (le plus avancé si l'historique en garde plusieurs), null si aucun. */
export async function lienGoogle(customerId: string, acces?: AccesGoogleAds): Promise<{ statut: StatutLienGoogle; ressource: string | null } | null> {
  const a = acces ?? (await accesGooglePlateforme());
  const lignes = await gaql<LigneLien>(
    a,
    `SELECT customer_client_link.client_customer, customer_client_link.status, customer_client_link.resource_name, customer_client_link.manager_link_id
     FROM customer_client_link WHERE customer_client_link.client_customer = 'customers/${customerId.replace(/\D/g, "")}'`,
    "liens du MCC",
    a.loginCustomerId ?? a.customerId,
  );
  const rang: Record<string, number> = { ACTIVE: 5, PENDING: 4, REFUSED: 3, CANCELED: 2, INACTIVE: 1 };
  const meilleur = lignes
    .map((l) => l.customerClientLink)
    .filter((l): l is NonNullable<LigneLien["customerClientLink"]> => !!l?.status)
    .sort((x, y) => (rang[y.status!] ?? 0) - (rang[x.status!] ?? 0))[0];
  return meilleur ? { statut: meilleur.status!, ressource: meilleur.resourceName ?? null } : null;
}

/** Invitation du MCC vers le compte client (l'entreprise l'accepte dans SON Google Ads). Écriture : hors prod, bloquée. */
export async function inviterGoogle(customerId: string): Promise<{ ok: true; ressource: string | null } | { ok: false; message: string }> {
  const id = customerId.replace(/\D/g, "");
  if (envoiBloque("google", `invitation MCC → ${id}`)) return { ok: false, message: "Invitation bloquée hors production (aucun envoi réel)." };
  const a = await accesGooglePlateforme();
  try {
    const r = (await mutateGoogle(a, a.loginCustomerId ?? a.customerId, "customerClientLinks", { operation: { create: { clientCustomer: `customers/${id}`, status: "PENDING" } } }, "invitation")) as {
      result?: { resourceName?: string };
    };
    return { ok: true, ressource: r.result?.resourceName ?? null };
  } catch (e) {
    return { ok: false, message: propre((e as Error).message) };
  }
}

/** Annule une invitation EN ATTENTE (statut CANCELED). Un lien déjà actif n'est pas touché. Hors prod : bloqué. */
export async function annulerInvitationGoogle(ressource: string): Promise<{ ok: boolean; message: string }> {
  if (envoiBloque("google", `annulation d'invitation ${ressource}`)) return { ok: false, message: "Annulation bloquée hors production." };
  const a = await accesGooglePlateforme();
  try {
    await mutateGoogle(a, a.loginCustomerId ?? a.customerId, "customerClientLinks", { operation: { update: { resourceName: ressource, status: "CANCELED" }, updateMask: "status" } }, "annulation d'invitation");
    return { ok: true, message: "Invitation annulée chez Google." };
  } catch (e) {
    return { ok: false, message: propre((e as Error).message) };
  }
}

/** Lecture du compte client par le MCC (nom, devise) : réussit seulement si le lien est ACTIF. */
export async function testerGoogle(customerId: string): Promise<VerdictAcces> {
  const id = customerId.replace(/\D/g, "");
  try {
    const a = { ...(await accesGooglePlateforme()) };
    const r = await gaql<{ customer?: { id?: string; descriptiveName?: string; currencyCode?: string } }>(a, "SELECT customer.id, customer.descriptive_name, customer.currency_code FROM customer LIMIT 1", "compte client", id);
    const c = r[0]?.customer;
    return { ok: true, message: `Accès confirmé : ${c?.descriptiveName || "compte"}${c?.currencyCode ? ` (${c.currencyCode})` : ""}.`, nomCompte: c?.descriptiveName ?? null };
  } catch (e) {
    const m = (e as Error).message;
    // Vérifié le 2026-11-20 : compte inconnu ou non lié → 401 CUSTOMER_NOT_FOUND ; lié sans droit → USER_PERMISSION_DENIED.
    if (/CUSTOMER_NOT_FOUND/.test(m)) return { ok: false, message: "Compte introuvable par le gestionnaire : numéro erroné ou invitation pas encore acceptée." };
    return { ok: false, message: /PERMISSION|not.*(linked|authori)|CUSTOMER_NOT_ENABLED/i.test(m) ? "Compte pas encore lié au gestionnaire (invitation à accepter)." : `Lecture refusée : ${propre(m)}` };
  }
}

// ── Meta ─────────────────────────────────────────────────────────────────────

async function lireGraph<T>(chemin: string, params: Record<string, string>, jeton: string): Promise<T> {
  const res = await fetch(`${GRAPH}/${chemin}?${new URLSearchParams({ ...params, access_token: jeton })}`, { signal: AbortSignal.timeout(DELAI), cache: "no-store" });
  const j = (await res.json().catch(() => ({}))) as T & { error?: { message?: string; code?: number } };
  if (!res.ok || j.error) throw new Error(j.error?.message ?? `HTTP ${res.status}`);
  return j;
}

const jetonSysteme = (): string | null => process.env.META_SYSTEM_USER_TOKEN || null;

const STATUT_COMPTE: Record<number, string> = { 1: "actif", 2: "désactivé", 3: "paiement à régler", 7: "en revue", 9: "en période de grâce", 101: "fermé" };

/** Le jeton système de la plateforme lit-il ce compte pub / cette page / ce pixel ? Renvoie nom et propriétaire. */
export async function testerMeta(type: Exclude<TypeLiaisonPub, "GOOGLE_ADS_CLIENT">, numero: string): Promise<VerdictAcces> {
  const jeton = jetonSysteme();
  if (!jeton) return { ok: false, message: "Jeton système Meta de la plateforme absent (configuration du serveur)." };
  try {
    if (type === "META_COMPTE_PUB") {
      const c = await lireGraph<{ name?: string; account_status?: number; currency?: string; business?: { id?: string; name?: string } }>(`act_${numero}`, { fields: "name,account_status,currency,business{id,name}" }, jeton);
      const statut = c.account_status ? STATUT_COMPTE[c.account_status] ?? `statut ${c.account_status}` : "statut inconnu";
      return { ok: true, message: `Accès confirmé : ${c.name ?? "compte"} (${statut}).`, nomCompte: c.name ?? null, proprietaire: c.business ? `${c.business.name ?? "?"} (${c.business.id ?? "?"})` : null };
    }
    if (type === "META_PAGE") {
      const p = await lireGraph<{ name?: string; access_token?: string; business?: { id?: string; name?: string } }>(numero, { fields: "name,access_token,business{id,name}" }, jeton);
      let abonne: boolean | null = null;
      if (p.access_token) {
        try {
          const apps = await lireGraph<{ data?: { id: string; subscribed_fields?: string[] }[] }>(`${numero}/subscribed_apps`, {}, p.access_token);
          abonne = (apps.data ?? []).some((a) => a.id === process.env.META_APP_ID && (a.subscribed_fields ?? []).includes("leadgen"));
        } catch {
          abonne = null;
        }
      }
      const suite = !p.access_token ? " — page non attribuée à l'utilisateur système (jeton de page absent)." : abonne ? " — Lead Ads abonnés." : " — Lead Ads pas encore abonnés.";
      return { ok: !!p.access_token, message: `Page ${p.name ?? numero}${suite}`, nomCompte: p.name ?? null, leadgenAbonne: abonne, proprietaire: p.business ? `${p.business.name ?? "?"} (${p.business.id ?? "?"})` : null };
    }
    const px = await lireGraph<{ name?: string; owner_business?: { id?: string; name?: string } }>(numero, { fields: "name,owner_business{id,name}" }, jeton);
    return { ok: true, message: `Accès confirmé : pixel ${px.name ?? numero}.`, nomCompte: px.name ?? null, proprietaire: px.owner_business ? `${px.owner_business.name ?? "?"} (${px.owner_business.id ?? "?"})` : null };
  } catch (e) {
    return { ok: false, message: `Pas d'accès pour la plateforme : ${propre((e as Error).message)}` };
  }
}

/** Abonne l'app de la plateforme aux Lead Ads (« leadgen ») de la page. Écriture chez Meta : hors prod, bloquée. */
export async function abonnerPageLeadAds(pageId: string): Promise<{ ok: boolean; message: string }> {
  const jeton = jetonSysteme();
  if (!jeton) return { ok: false, message: "Jeton système Meta de la plateforme absent." };
  if (envoiBloque("meta", `abonnement leadgen de la page ${pageId}`)) return { ok: false, message: "Abonnement bloqué hors production." };
  try {
    const p = await lireGraph<{ access_token?: string }>(pageId, { fields: "access_token" }, jeton);
    if (!p.access_token) return { ok: false, message: "Page non attribuée à l'utilisateur système (jeton de page absent)." };
    const res = await fetch(`${GRAPH}/${pageId}/subscribed_apps`, {
      method: "POST",
      body: new URLSearchParams({ subscribed_fields: "leadgen", access_token: p.access_token }),
      signal: AbortSignal.timeout(DELAI),
    });
    if (!res.ok) return { ok: false, message: `Meta refuse l'abonnement (HTTP ${res.status}).` };
    return { ok: true, message: "Lead Ads de la page abonnés." };
  } catch (e) {
    return { ok: false, message: propre((e as Error).message) };
  }
}

/** Test d'une liaison, quelle que soit la plateforme. */
export async function testerLiaison(type: TypeLiaisonPub, numero: string): Promise<VerdictAcces> {
  return type === "GOOGLE_ADS_CLIENT" ? testerGoogle(numero) : testerMeta(type, numero);
}
