/**
 * Réseaux sociaux + Meta Ads pour « Marketing & analyse ».
 *  - Statistiques organiques et publications : API publique de l'instance Postiz auto-hébergée,
 *    POSTIZ_API_URL (défaut http://postiz:5000/api/public/v1, réseau Docker postiz_postiz-network) + POSTIZ_API_KEY.
 *  - Publicité Meta : Graph API insights en direct, compte de l'organisation (integrationDe), jeton système.
 * Cache mémoire 15 min par organisation et par période (les réseaux ne bougent pas à la minute et Postiz
 * interroge Meta/LinkedIn/TikTok à chaque appel). Toute panne → bloc « indisponible », jamais d'erreur de page.
 */

import { getOrgId } from "@/lib/organisation/contexte";
import { enCacheParOrganisation } from "@/lib/cache/organisation";
import { exigerIntegration, integrationDe } from "@/lib/organisation/integrations";
import {
  compterPublications,
  joursPourReseau,
  leadsMeta,
  NOMS_RESEAUX,
  resumerCanal,
  type Indicateur,
  type SerieBrute,
} from "@/lib/marketing/reseaux";
import { compteMetaCourant, getMetaAccessToken } from "@/lib/marketing/meta-ads";
import { prismaOrg } from "@/lib/organisation/db";

const JOUR_MS = 86_400_000;
const CACHE_MS = 15 * 60_000;
import { GRAPH } from "@/lib/marketing/meta-graph";

export interface PublicationRecente {
  date: string;
  extrait: string;
  url: string | null;
  etat: string;
}

export interface CanalSocial {
  id: string;
  reseau: string;
  nomReseau: string;
  compte: string;
  photo: string | null;
  indicateurs: Indicateur[];
  /** Jours réellement couverts (0 = état du compte) ; `borne` = l'historique du réseau est plus court que la période. */
  effectif: number;
  borne: boolean;
  publications: { publiees: number; planifiees: number; echecs: number };
  recentes: PublicationRecente[];
  erreur?: string;
}

export interface TotauxPub {
  depense: number;
  impressions: number;
  portee: number;
  clics: number;
  leads: number;
}

export interface MetaAdsStats {
  compte: string;
  devise: string;
  actif: boolean;
  campagnesActives: number;
  courant: TotauxPub;
  precedent: TotauxPub;
  campagnes: (TotauxPub & { nom: string })[];
  erreur?: string;
}

export interface StatsReseaux {
  canaux: CanalSocial[];
  aVenir: number;
  meta: MetaAdsStats | null;
  google: MetaAdsStats | null;
  postizErreur?: string;
  majA: string;
}


async function postiz<T>(chemin: string): Promise<T> {
  // Opératrice : Postiz du .env (comme avant) ; autre organisation : SON Postiz (coffre, lot I0).
  const cfg = await exigerIntegration(await getOrgId(), "postiz");
  const cle = cfg.apiKey;
  if (!cle) throw new Error("POSTIZ_API_KEY manquant");
  const base = (cfg.apiUrl || "http://postiz:5000/api/public/v1").replace(/\/$/, "");
  const res = await fetch(`${base}${chemin}`, {
    headers: { Authorization: cle },
    signal: AbortSignal.timeout(20_000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Postiz ${res.status}`);
  return (await res.json()) as T;
}

interface IntegrationPostiz {
  id: string;
  name: string;
  identifier: string;
  picture?: string | null;
  disabled?: boolean;
  profile?: string | null;
}

interface PostPostiz {
  id: string;
  state: string;
  publishDate: string;
  releaseURL?: string | null;
  content?: string | null;
  integration?: { id: string } | null;
}

const extrait = (html: string | null | undefined): string =>
  (html ?? "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim().slice(0, 90);

async function canaux(jours: number): Promise<{ canaux: CanalSocial[]; aVenir: number }> {
  const integrations = (await postiz<IntegrationPostiz[]>("/integrations")).filter((i) => !i.disabled);
  const fin = new Date();
  const debut = new Date(fin.getTime() - jours * JOUR_MS);
  const [passes, futurs] = await Promise.all([
    postiz<{ posts: PostPostiz[] }>(`/posts?startDate=${debut.toISOString()}&endDate=${fin.toISOString()}`).then((r) => r.posts ?? []),
    postiz<{ posts: PostPostiz[] }>(`/posts?startDate=${fin.toISOString()}&endDate=${new Date(fin.getTime() + 90 * JOUR_MS).toISOString()}`).then((r) => r.posts ?? []),
  ]);

  const liste = await Promise.all(
    integrations.map(async (i): Promise<CanalSocial> => {
      const { demande, effectif, comparable, borne } = joursPourReseau(i.identifier, jours);
      const sesPosts = passes.filter((p) => p.integration?.id === i.id);
      const base = {
        id: i.id,
        reseau: i.identifier,
        nomReseau: NOMS_RESEAUX[i.identifier] ?? i.identifier,
        // « @pseudo » seulement là où c'est un pseudo (Instagram, TikTok) ; Facebook/LinkedIn : nom de la page.
        compte: i.profile && /^(instagram|tiktok)/.test(i.identifier) ? `@${i.profile.replace(/^@/, "")}` : i.name,
        photo: i.picture || null,
        effectif,
        borne,
        publications: compterPublications(sesPosts),
        recentes: sesPosts
          .filter((p) => p.state === "PUBLISHED")
          .sort((a, b) => b.publishDate.localeCompare(a.publishDate))
          .slice(0, 3)
          .map((p) => ({ date: p.publishDate, extrait: extrait(p.content), url: p.releaseURL || null, etat: p.state })),
      };
      try {
        const series = await postiz<SerieBrute[]>(`/analytics/${i.id}?date=${demande}`);
        return { ...base, indicateurs: resumerCanal(series, effectif, comparable) };
      } catch (e) {
        return { ...base, indicateurs: [], erreur: (e as Error).message };
      }
    }),
  );
  const ordre = ["facebook", "instagram", "tiktok", "linkedin-page", "linkedin"];
  const rang = (r: string) => (ordre.includes(r) ? ordre.indexOf(r) : ordre.length);
  liste.sort((a, b) => rang(a.reseau) - rang(b.reseau));
  return { canaux: liste, aVenir: futurs.filter((p) => p.state === "QUEUE").length };
}

async function graph<T>(chemin: string, params: Record<string, string>, jeton: string): Promise<T> {
  const res = await fetch(`${GRAPH}/${chemin}?${new URLSearchParams({ ...params, access_token: jeton })}`, {
    signal: AbortSignal.timeout(20_000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Meta ${res.status} ${(await res.text()).slice(0, 160)}`);
  return (await res.json()) as T;
}

interface LigneInsight {
  spend?: string;
  impressions?: string;
  reach?: string;
  clicks?: string;
  actions?: { action_type: string; value: string }[];
  campaign_name?: string;
}

const totaux = (l: LigneInsight | undefined): TotauxPub => ({
  depense: Number(l?.spend ?? 0) || 0,
  impressions: Number(l?.impressions ?? 0) || 0,
  portee: Number(l?.reach ?? 0) || 0,
  clics: Number(l?.clicks ?? 0) || 0,
  leads: leadsMeta(l?.actions),
});

const jourMeta = (d: Date) => d.toISOString().slice(0, 10);

async function metaAds(jours: number): Promise<MetaAdsStats | null> {
  // Compte de l'organisation (integrationDe) : Exemple = .env ; autre = SA liaison ACTIVE (accès partenaire), sinon rien.
  const compte = await compteMetaCourant();
  const jeton = await getMetaAccessToken();
  if (!compte || !jeton) return null;
  const fin = new Date();
  const debut = new Date(fin.getTime() - (jours - 1) * JOUR_MS);
  const finPrec = new Date(debut.getTime() - JOUR_MS);
  const debutPrec = new Date(finPrec.getTime() - (jours - 1) * JOUR_MS);
  const champs = "spend,impressions,reach,clicks,actions";
  const plage = (a: Date, b: Date) => JSON.stringify({ since: jourMeta(a), until: jourMeta(b) });
  try {
    const [infos, cour, prec, camp, actives] = await Promise.all([
      graph<{ name: string; currency: string; account_status: number }>(compte, { fields: "name,currency,account_status" }, jeton),
      graph<{ data: LigneInsight[] }>(`${compte}/insights`, { fields: champs, time_range: plage(debut, fin) }, jeton),
      graph<{ data: LigneInsight[] }>(`${compte}/insights`, { fields: champs, time_range: plage(debutPrec, finPrec) }, jeton),
      graph<{ data: LigneInsight[] }>(`${compte}/insights`, { fields: `campaign_name,${champs}`, level: "campaign", time_range: plage(debut, fin), limit: "50" }, jeton),
      graph<{ data: unknown[] }>(`${compte}/campaigns`, { fields: "id", effective_status: JSON.stringify(["ACTIVE"]), limit: "100" }, jeton),
    ]);
    return {
      compte: infos.name,
      devise: infos.currency,
      actif: infos.account_status === 1,
      campagnesActives: actives.data?.length ?? 0,
      courant: totaux(cour.data?.[0]),
      precedent: totaux(prec.data?.[0]),
      campagnes: (camp.data ?? [])
        .map((l) => ({ nom: l.campaign_name ?? "—", ...totaux(l) }))
        .sort((a, b) => b.depense - a.depense)
        .slice(0, 5),
    };
  } catch (e) {
    const vide = { depense: 0, impressions: 0, portee: 0, clics: 0, leads: 0 };
    return { compte: compte, devise: "CAD", actif: false, campagnesActives: 0, courant: vide, precedent: vide, campagnes: [], erreur: (e as Error).message };
  }
}

/** Google Ads : lu depuis AdInsight (synchro quotidienne 06:15 /api/worker/ads-sync). */
async function googleAds(jours: number): Promise<MetaAdsStats | null> {
  // Compte de l'organisation (integrationDe) : Exemple = .env ; autre = SA liaison ACTIVE sous le MCC, sinon rien.
  const id = (await integrationDe(await getOrgId(), "google_ads"))?.customerId;
  if (!id) return null;
  const { prisma } = await import("@/lib/prisma");
  const auj = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
  const debut = new Date(auj.getTime() - (jours - 1) * JOUR_MS);
  const debutPrec = new Date(debut.getTime() - jours * JOUR_MS);
  const lignes = await (await prismaOrg()).db.adInsight.findMany({ where: { platform: "GOOGLE", date: { gte: debutPrec } } });
  const vide = (): TotauxPub => ({ depense: 0, impressions: 0, portee: 0, clics: 0, leads: 0 });
  const ajoute = (t: TotauxPub, l: (typeof lignes)[number]) => {
    t.depense += Number(l.spend) || 0;
    t.impressions += l.impressions;
    t.clics += l.clicks;
    t.leads += l.leads;
  };
  const courant = vide();
  const precedent = vide();
  const parCamp = new Map<string, TotauxPub & { nom: string }>();
  for (const l of lignes) {
    if (l.date >= debut) {
      ajoute(courant, l);
      const c = parCamp.get(l.campaignId) ?? { nom: l.campaignName || "—", ...vide() };
      ajoute(c, l);
      parCamp.set(l.campaignId, c);
    } else ajoute(precedent, l);
  }
  const campagnes = [...parCamp.values()].sort((a, b) => b.depense - a.depense);
  const d = id.replace(/\D/g, "");
  return {
    compte: `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`,
    devise: "CAD",
    actif: true,
    campagnesActives: campagnes.filter((c) => c.depense > 0).length,
    courant,
    precedent,
    campagnes: campagnes.slice(0, 5),
  };
}

/**
 * Réseaux + Meta Ads pour la période (jours), en cache 15 min PAR ORGANISATION (lib/cache/organisation.ts). Avant
 * (2026-11-20) : cache en mémoire par période SEULEMENT — une autre entreprise pouvait voir 15 min les statistiques
 * (pubs Meta / Google) de Exemple. Une panne Postiz n'est pas mise en cache (on réessaie au prochain affichage).
 * Invalidé par la synchronisation des pubs et par tout changement d'intégration.
 */
export async function statsReseaux(jours: number): Promise<StatsReseaux> {
  return statsReseauxOrg(await getOrgId(), jours);
}

const statsReseauxOrg = enCacheParOrganisation(
  "reseaux",
  async (_org: string, jours: number): Promise<StatsReseaux> => {
    const [social, meta, google] = await Promise.all([
      canaux(jours).catch((e: Error) => ({ canaux: [] as CanalSocial[], aVenir: 0, erreur: e.message })),
      metaAds(jours).catch(() => null),
      googleAds(jours).catch(() => null),
    ]);
    return {
      canaux: social.canaux,
      aVenir: social.aVenir,
      meta,
      google,
      postizErreur: "erreur" in social ? social.erreur : undefined,
      majA: new Date().toISOString(),
    };
  },
  { revalidate: CACHE_MS / 1000, neRienGarderSi: (d) => !!d.postizErreur },
);
