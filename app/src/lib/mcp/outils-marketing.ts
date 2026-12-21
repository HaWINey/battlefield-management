/**
 * Outils MCP « marketing & réseaux sociaux » (planifier les prochaines vidéos depuis Claude Cowork).
 *  - stats : Postiz (organique) + Meta Ads (server/reseaux-sociaux.ts), entonnoir (server/marketing-analyse.ts) ;
 *  - performance par publication : Graph API Meta en direct (jeton de Page tiré du jeton système) ;
 *  - calendrier, médias, création/suppression de publications : API publique de Postiz ;
 *  - idées / scripts : calendrier de contenu du CRM (ContentPost, page /marketing).
 * Calculs purs : lib/marketing/publication.ts.
 */

import { getOrgId } from "@/lib/organisation/contexte";
import { exigerIntegration } from "@/lib/organisation/integrations";
import { prismaOrg } from "@/lib/organisation/db";
import { envoiBloque } from "@/lib/environnement";
import type { McpTool } from "@/lib/mcp/tools";
import { getMetaAccessToken, pageMetaCourante } from "@/lib/marketing/meta-ads";
import { lirePeriode } from "@/lib/marketing/entonnoir";
import { NOMS_RESEAUX } from "@/lib/marketing/reseaux";
import {
  contientUnPrix,
  reglagesPour,
  resumeParType,
  tauxInteraction,
  texteVersHtml,
  trierPerf,
  type PerfPublication,
  type TriPerf,
} from "@/lib/marketing/publication";
import { statsReseaux } from "@/server/reseaux-sociaux";
import { tableauMarketing } from "@/server/marketing-analyse";
import { chercherFichiersMedias, documentVersPostiz } from "@/lib/postiz/fichiers";
import { POSTIZ_URL_PUBLIQUE } from "@/lib/postiz/espace-pur";

import { GRAPH } from "@/lib/marketing/meta-graph";
const JOUR_MS = 86_400_000;

const s = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const n = (v: unknown, def: number, min: number, max: number): number => {
  const x = typeof v === "number" ? v : Number(v);
  return Number.isFinite(x) ? Math.min(max, Math.max(min, Math.round(x))) : def;
};
const extrait = (html: string | null | undefined, max = 300) =>
  (html ?? "").replace(/<\/p><p>/g, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").trim().slice(0, max);

// ── Postiz ──────────────────────────────────────────────────────────────────

async function postiz<T>(chemin: string, init?: { method?: string; body?: unknown }): Promise<T> {
  // Opératrice : Postiz du .env (comme avant) ; autre organisation : SON Postiz (coffre, lot I0).
  const cfg = await exigerIntegration(await getOrgId(), "postiz");
  const cle = cfg.apiKey;
  if (!cle) throw new Error("POSTIZ_API_KEY manquant");
  const base = (cfg.apiUrl || "http://postiz:5000/api/public/v1").replace(/\/$/, "");
  if ((init?.method ?? "GET") !== "GET" && envoiBloque("postiz", `${init?.method} ${chemin}`)) return null as T;
  const res = await fetch(`${base}${chemin}`, {
    method: init?.method ?? "GET",
    headers: { Authorization: cle, ...(init?.body !== undefined ? { "Content-Type": "application/json" } : {}) },
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(60_000),
    cache: "no-store",
  });
  const texte = await res.text();
  if (!res.ok) throw new Error(`Postiz ${res.status} ${texte.slice(0, 300)}`);
  return (texte ? JSON.parse(texte) : null) as T;
}

interface Canal {
  id: string;
  name: string;
  identifier: string;
  disabled?: boolean;
  profile?: string | null;
}

async function canaux(): Promise<Canal[]> {
  return (await postiz<Canal[]>("/integrations")).filter((c) => !c.disabled);
}

/** « facebook », « instagram », « linkedin », « tiktok » ou un id Postiz → canaux correspondants. */
async function resoudreCanaux(demandes: string[]): Promise<Canal[]> {
  const tous = await canaux();
  const choisis = new Map<string, Canal>();
  for (const d of demandes.map((x) => x.toLowerCase().trim()).filter(Boolean)) {
    const trouves = tous.filter((c) => c.id.toLowerCase() === d || c.identifier === d || c.identifier.startsWith(d));
    if (!trouves.length) throw new Error(`Canal inconnu : ${d}. Canaux : ${tous.map((c) => `${c.identifier} (${c.id})`).join(", ")}`);
    for (const c of trouves) choisis.set(c.id, c);
  }
  return [...choisis.values()];
}

// ── Meta : performance de chaque publication ────────────────────────────────

async function graph<T>(chemin: string, params: Record<string, string>, jeton: string): Promise<T> {
  const res = await fetch(`${GRAPH}/${chemin}?${new URLSearchParams({ ...params, access_token: jeton })}`, { signal: AbortSignal.timeout(20_000), cache: "no-store" });
  const j = (await res.json()) as T & { error?: { message: string } };
  if (!res.ok || j.error) throw new Error(`Meta : ${j.error?.message ?? res.status}`);
  return j;
}

// Cache du jeton de page PAR ORGANISATION ET PAR PAGE (jamais le jeton de page d'une entreprise servi à une autre).
const pageCache = new Map<string, { a: number; jeton: string; ig: string | null }>();
async function pageMeta(): Promise<{ pageId: string; jeton: string; ig: string | null }> {
  // Page de l'organisation (integrationDe) : Exemple = META_PAGE_ID ; autre = SA page liée (accès partenaire), sinon refus.
  const pageId = (await pageMetaCourante()) ?? "";
  if (!pageId) throw new Error("Aucune page Facebook liée pour cette entreprise.");
  const cle = `${await getOrgId()}|${pageId}`;
  const c = pageCache.get(cle);
  if (c && Date.now() - c.a < 30 * 60_000) return { pageId, jeton: c.jeton, ig: c.ig };
  const sys = await getMetaAccessToken();
  if (!sys) throw new Error("Jeton Meta manquant");
  const p = await graph<{ access_token?: string; instagram_business_account?: { id: string } }>(pageId, { fields: "access_token,instagram_business_account" }, sys);
  if (!p.access_token) throw new Error("Jeton de Page indisponible");
  const n = { a: Date.now(), jeton: p.access_token, ig: p.instagram_business_account?.id ?? null };
  pageCache.set(cle, n);
  return { pageId, jeton: n.jeton, ig: n.ig };
}

type Insights = { data: { name: string; values?: { value: unknown }[] }[] };
const valeurs = (i: Insights | null): Record<string, unknown> =>
  Object.fromEntries((i?.data ?? []).map((m) => [m.name, m.values?.[0]?.value ?? null]));
const nb = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

async function insightsSouples(id: string, metriques: string[][], jeton: string): Promise<Record<string, unknown>> {
  for (const m of metriques) {
    try {
      return valeurs(await graph<Insights>(`${id}/insights`, { metric: m.join(",") }, jeton));
    } catch {
      /* métrique non offerte pour ce type : on essaie la liste suivante */
    }
  }
  return {};
}

async function parLots<T, R>(items: T[], taille: number, f: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += taille) out.push(...(await Promise.all(items.slice(i, i + taille).map(f))));
  return out;
}

async function perfInstagram(jours: number, limite: number): Promise<PerfPublication[]> {
  const { jeton, ig } = await pageMeta();
  if (!ig) return [];
  const depuis = Date.now() - jours * JOUR_MS;
  const r = await graph<{ data: { id: string; caption?: string; media_type: string; media_product_type?: string; permalink?: string; timestamp: string; like_count?: number; comments_count?: number }[] }>(
    `${ig}/media`,
    { fields: "id,caption,media_type,media_product_type,permalink,timestamp,like_count,comments_count", limit: String(Math.min(100, limite * 2)) },
    jeton,
  );
  const medias = r.data.filter((m) => Date.parse(m.timestamp) >= depuis).slice(0, limite);
  return parLots(medias, 5, async (m) => {
    const reel = m.media_product_type === "REELS";
    const v = await insightsSouples(
      m.id,
      reel
        ? [["reach", "saved", "shares", "views", "total_interactions", "ig_reels_avg_watch_time"], ["reach", "saved", "shares", "total_interactions"]]
        : [["reach", "saved", "shares", "views", "total_interactions"], ["reach", "saved", "shares", "total_interactions"], ["reach"]],
      jeton,
    );
    const moyMs = nb(v.ig_reels_avg_watch_time);
    return {
      reseau: "instagram" as const,
      id: m.id,
      date: m.timestamp,
      type: reel ? "REEL" : m.media_type === "CAROUSEL_ALBUM" ? "CARROUSEL" : m.media_type === "VIDEO" ? "VIDEO" : "IMAGE",
      texte: (m.caption ?? "").slice(0, 400),
      lien: m.permalink ?? null,
      vues: nb(v.views),
      portee: nb(v.reach),
      interactions: nb(v.total_interactions),
      jaime: m.like_count ?? null,
      commentaires: m.comments_count ?? null,
      partages: nb(v.shares),
      enregistrements: nb(v.saved),
      clics: null,
      tempsMoyenVisionnementS: moyMs === null ? null : Math.round(moyMs / 100) / 10,
    };
  });
}

async function perfFacebook(jours: number, limite: number): Promise<PerfPublication[]> {
  const { pageId, jeton } = await pageMeta();
  const depuis = Math.floor((Date.now() - jours * JOUR_MS) / 1000);
  const r = await graph<{ data: { id: string; message?: string; created_time: string; permalink_url?: string; status_type?: string; shares?: { count: number }; reactions?: { summary?: { total_count: number } }; comments?: { summary?: { total_count: number } }; attachments?: { data?: { media_type?: string; type?: string }[] } }[] }>(
    `${pageId}/posts`,
    {
      fields: "id,message,created_time,permalink_url,status_type,shares,reactions.summary(true).limit(0),comments.summary(true).limit(0),attachments{media_type,type}",
      since: String(depuis),
      limit: String(Math.min(100, limite)),
    },
    jeton,
  );
  return parLots(r.data.slice(0, limite), 5, async (p) => {
    const v = await insightsSouples(p.id, [["post_media_view", "post_total_media_view_unique", "post_clicks", "post_video_views"], ["post_media_view", "post_clicks"], ["post_clicks"]], jeton);
    const att = p.attachments?.data?.[0];
    const type = (att?.media_type ?? att?.type ?? p.status_type ?? "post").toUpperCase();
    const reactions = p.reactions?.summary?.total_count ?? null;
    const commentaires = p.comments?.summary?.total_count ?? null;
    const partages = p.shares?.count ?? 0;
    return {
      reseau: "facebook" as const,
      id: p.id,
      date: p.created_time,
      type: type === "VIDEO" ? "VIDEO" : type === "PHOTO" ? "IMAGE" : type === "ALBUM" ? "CARROUSEL" : type,
      texte: (p.message ?? "").slice(0, 400),
      lien: p.permalink_url ?? null,
      vues: nb(v.post_media_view),
      portee: nb(v.post_total_media_view_unique),
      interactions: (reactions ?? 0) + (commentaires ?? 0) + partages,
      jaime: reactions,
      commentaires,
      partages,
      enregistrements: null,
      clics: nb(v.post_clicks),
      tempsMoyenVisionnementS: null,
    };
  });
}

// ── Outils ──────────────────────────────────────────────────────────────────

const PERIODE = { type: "number", enum: [7, 30, 90, 365], description: "Période en jours (7, 30, 90 ou 365 ; défaut 30)" };

export const OUTILS_MARKETING: McpTool[] = [
  {
    name: "stats_reseaux",
    description:
      "Statistiques des réseaux sociaux de Exemple (Facebook, Instagram, TikTok, LinkedIn, via Postiz) + Meta Ads, sur la période, avec comparaison à la période précédente quand le réseau le permet : impressions/portée/vues, interactions, abonnés, publications publiées/planifiées/échouées, dépenses pub, leads Meta. Même données que le tableau « Marketing & analyse » du CRM.",
    inputSchema: { type: "object", properties: { jours: PERIODE } },
    handler: async (a) => statsReseaux(lirePeriode(String(a.jours ?? 30))),
  },
  {
    name: "tableau_marketing",
    description:
      "Entonnoir marketing du CRM sur la période (jours civils de Québec) : par source (site, Facebook/Instagram, Google, SoumissionRénovation (achetés), Porte-à-porte, Visualiseur IA, référence, publicité…) visites → demandes → soumissions → contrats signés → revenu, dépenses (pubs Meta + Google, prix des leads achetés, commissions du porte-à-porte) et coût par demande, avec la période précédente. coutParLead = LE coût par lead du CRM (dépense ÷ leads des sources payantes, aussi par RDV et par contrat), même calcul que les pages Marketing et Pubs. Sert à savoir quels canaux et quels sujets amènent de VRAIS clients.",
    inputSchema: { type: "object", properties: { jours: PERIODE } },
    handler: async (a) => tableauMarketing(lirePeriode(String(a.jours ?? 30))),
  },
  {
    name: "performance_publications",
    description:
      "Performance de CHAQUE publication Facebook et Instagram de Exemple (Graph API Meta, en direct) : vues, portée, interactions, j'aime, commentaires, partages, enregistrements, clics, temps moyen de visionnement des Reels, + taux d'interaction, + moyennes par type (Reel, vidéo, image, carrousel). Pour repérer les sujets, formats et accroches qui marchent avant d'écrire les prochaines vidéos. (TikTok/LinkedIn : seulement les stats de compte, voir stats_reseaux.)",
    inputSchema: {
      type: "object",
      properties: {
        reseau: { type: "string", enum: ["tous", "instagram", "facebook"], description: "Défaut : tous" },
        jours: { type: "number", description: "Publications des N derniers jours (défaut 90, max 365)" },
        limite: { type: "number", description: "Nombre max de publications par réseau (défaut 25, max 60)" },
        tri: { type: "string", enum: ["vues", "portee", "interactions", "taux", "date"], description: "Défaut : vues" },
      },
    },
    handler: async (a) => {
      const reseau = s(a.reseau) || "tous";
      const jours = n(a.jours, 90, 1, 365);
      const limite = n(a.limite, 25, 1, 60);
      const tri = (["vues", "portee", "interactions", "taux", "date"].includes(s(a.tri)) ? s(a.tri) : "vues") as TriPerf;
      const erreurs: string[] = [];
      const [ig, fb] = await Promise.all([
        reseau === "facebook" ? [] : perfInstagram(jours, limite).catch((e: Error) => (erreurs.push(`Instagram : ${e.message}`), [] as PerfPublication[])),
        reseau === "instagram" ? [] : perfFacebook(jours, limite).catch((e: Error) => (erreurs.push(`Facebook : ${e.message}`), [] as PerfPublication[])),
      ]);
      const toutes = trierPerf([...ig, ...fb], tri).map((p) => ({ ...p, tauxInteraction: tauxInteraction(p) }));
      return { jours, tri, nombre: toutes.length, parType: resumeParType(toutes), publications: toutes, ...(erreurs.length ? { erreurs } : {}) };
    },
  },
  {
    name: "calendrier_publications",
    description:
      "Publications Postiz (tous réseaux) entre deux dates : date, réseau, état (QUEUE = planifiée, PUBLISHED, ERROR, DRAFT), texte, lien publié, identifiant de groupe. Par défaut : 7 jours passés → 45 jours à venir. Sert à voir ce qui est déjà prévu et les trous à combler.",
    inputSchema: {
      type: "object",
      properties: {
        debut: { type: "string", description: "Date ISO (défaut : il y a 7 jours)" },
        fin: { type: "string", description: "Date ISO (défaut : dans 45 jours)" },
      },
    },
    handler: async (a) => {
      const debut = s(a.debut) ? new Date(s(a.debut)) : new Date(Date.now() - 7 * JOUR_MS);
      const fin = s(a.fin) ? new Date(s(a.fin)) : new Date(Date.now() + 45 * JOUR_MS);
      if (isNaN(debut.getTime()) || isNaN(fin.getTime())) return { error: "Dates invalides (format ISO attendu)" };
      const [r, cs] = await Promise.all([
        postiz<{ posts: { id: string; group: string; state: string; publishDate: string; releaseURL?: string | null; content?: string; integration?: { id: string; identifier?: string; name?: string } }[] }>(
          `/posts?startDate=${debut.toISOString()}&endDate=${fin.toISOString()}`,
        ),
        canaux(),
      ]);
      const parId = new Map(cs.map((c) => [c.id, c]));
      const posts = (r.posts ?? [])
        .map((p) => {
          const c = p.integration?.id ? parId.get(p.integration.id) : undefined;
          const ident = c?.identifier ?? p.integration?.identifier ?? "?";
          return { id: p.id, groupe: p.group, date: p.publishDate, reseau: NOMS_RESEAUX[ident] ?? ident, compte: c?.name ?? p.integration?.name ?? null, etat: p.state, texte: extrait(p.content), lien: p.releaseURL || null };
        })
        .sort((x, y) => x.date.localeCompare(y.date));
      return { debut: debut.toISOString(), fin: fin.toISOString(), nombre: posts.length, publications: posts };
    },
  },
  {
    name: "canaux_postiz",
    description: "Comptes de réseaux sociaux branchés dans Postiz (id, réseau, nom). TikTok : app en attente d'approbation → les publications TikTok restent privées (SELF_ONLY) d'ici là.",
    inputSchema: { type: "object", properties: {} },
    handler: async () => (await canaux()).map((c) => ({ id: c.id, reseau: c.identifier, nom: c.name, profil: c.profile ?? null })),
  },
  {
    name: "medias_postiz",
    description: "Bibliothèque de médias Postiz (photos et vidéos déjà téléversées) : id, nom, adresse. À réutiliser dans planifier_publication (champ medias).",
    inputSchema: { type: "object", properties: { page: { type: "number", description: "Page (défaut 1)" } } },
    handler: async (a) => postiz(`/media?page=${n(a.page, 1, 1, 500)}`),
  },
  {
    name: "fichiers_crm",
    description:
      "Photos et vidéos des Fichiers du CRM (chantiers, clients, dossiers), les plus récentes d'abord : id, nom, genre, date, projet, client, dossier, et l'adresse Postiz si déjà envoyée. Les id servent à fichier_vers_postiz ou au champ « documents » de planifier_publication.",
    inputSchema: {
      type: "object",
      properties: {
        recherche: { type: "string", description: "Mot dans le nom du fichier, du projet, du client ou du dossier" },
        projet_id: { type: "string" },
        client_id: { type: "string" },
        dossier_id: { type: "string" },
        genre: { type: "string", enum: ["photo", "video"] },
        jours: { type: "number", description: "Ajoutés dans les N derniers jours" },
        limite: { type: "number", description: "Défaut 30, max 200" },
      },
    },
    handler: async (a) =>
      chercherFichiersMedias({
        recherche: s(a.recherche) || undefined,
        projetId: s(a.projet_id) || undefined,
        clientId: s(a.client_id) || undefined,
        dossierId: s(a.dossier_id) || undefined,
        genre: s(a.genre) === "photo" ? "photo" : s(a.genre) === "video" ? "video" : undefined,
        depuis: a.jours !== undefined ? new Date(Date.now() - n(a.jours, 30, 1, 3650) * JOUR_MS) : undefined,
        limite: n(a.limite, 30, 1, 200),
      }),
  },
  {
    name: "fichier_vers_postiz",
    description:
      "Copie des photos/vidéos du CRM (id de fichiers_crm) dans la bibliothèque de médias de Postiz. Rien n'est publié. Un fichier déjà envoyé n'est pas renvoyé. Retourne l'adresse Postiz de chaque média (utilisable dans planifier_publication).",
    inputSchema: {
      type: "object",
      properties: { documents: { type: "array", items: { type: "string" }, description: "Id de fichiers du CRM (max 20)" } },
      required: ["documents"],
    },
    handler: async (a) => {
      const ids = (Array.isArray(a.documents) ? a.documents.map(String) : [s(a.documents)]).map((x) => x.trim()).filter(Boolean).slice(0, 20);
      if (!ids.length) return { error: "documents requis" };
      const resultats = [];
      for (const id of ids) {
        try {
          const m = await documentVersPostiz(id);
          resultats.push({ document: id, nom: m.nom, ok: true, deja: m.deja, media: m.id, adresse: m.path });
        } catch (e) {
          resultats.push({ document: id, ok: false, erreur: e instanceof Error ? e.message : String(e) });
        }
      }
      return resultats;
    },
  },
  {
    name: "planifier_publication",
    description:
      "Crée une publication dans Postiz sur un ou plusieurs réseaux. Mode « brouillon » (DÉFAUT, rien ne part), « planifier » (part seule à la date) ou « maintenant ». AVANT « planifier » ou « maintenant » : montrer le texte, les réseaux et la date à l'admin et attendre sa confirmation explicite. Refusé si le texte contient un prix (convention Exemple). Instagram et TikTok exigent au moins un média ; TikTok = vidéo. Médias : « documents » = id de fichiers_crm (photos/vidéos du CRM, envoyées à Postiz automatiquement) et/ou « medias » = adresses https publiques ou adresses de medias_postiz. Retourne l'identifiant de groupe (pour supprimer_publication).",
    inputSchema: {
      type: "object",
      properties: {
        canaux: { type: "array", items: { type: "string" }, description: "« facebook », « instagram », « linkedin », « tiktok » ou ids de canaux_postiz" },
        texte: { type: "string", description: "Texte de la publication (sauts de ligne conservés). Pas de prix. Signer « Exemple » si pertinent." },
        date: { type: "string", description: "Date/heure ISO avec fuseau (ex. 2026-11-12T09:00:00-05:00). Obligatoire pour « planifier »." },
        mode: { type: "string", enum: ["brouillon", "planifier", "maintenant"], description: "Défaut : brouillon" },
        documents: { type: "array", items: { type: "string" }, description: "Id de photos/vidéos du CRM (fichiers_crm), dans l'ordre voulu" },
        medias: { type: "array", items: { type: "string" }, description: "Adresses des photos/vidéos (https)" },
        titre_facebook: { type: "string", description: "Titre (vidéos Facebook), facultatif" },
        instagram_type: { type: "string", enum: ["post", "story"], description: "Défaut : post (une vidéo devient un Reel)" },
        tiktok_confidentialite: { type: "string", enum: ["SELF_ONLY", "PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS", "FOLLOWER_OF_CREATOR"], description: "Défaut SELF_ONLY (obligatoire tant que l'app TikTok n'est pas approuvée)" },
      },
      required: ["canaux", "texte"],
    },
    handler: async (a) => {
      const texte = typeof a.texte === "string" ? a.texte.trim() : "";
      if (!texte) return { error: "texte requis" };
      if (contientUnPrix(texte)) return { error: "Refusé : le texte contient un prix. Convention Exemple : jamais de prix dans une publication." };
      const mode = s(a.mode) || "brouillon";
      if (!["brouillon", "planifier", "maintenant"].includes(mode)) return { error: "mode invalide" };
      const date = s(a.date) ? new Date(s(a.date)) : new Date(Date.now() + 60 * 60_000);
      if (isNaN(date.getTime())) return { error: "date invalide (ISO attendu)" };
      if (mode === "planifier" && (!s(a.date) || date.getTime() < Date.now() + 60_000)) return { error: "« planifier » exige une date future" };
      const choisis = await resoudreCanaux(Array.isArray(a.canaux) ? a.canaux.map(String) : [s(a.canaux)]);
      if (!choisis.length) return { error: "aucun canal" };

      const urls = (Array.isArray(a.medias) ? a.medias.map(String) : []).map((u) => u.trim()).filter(Boolean).slice(0, 10);
      for (const u of urls) if (!/^https:\/\//.test(u)) return { error: `Média non https : ${u}` };
      const docs = (Array.isArray(a.documents) ? a.documents.map(String) : []).map((x) => x.trim()).filter(Boolean).slice(0, 10);
      const besoinMedia = choisis.filter((c) => c.identifier.startsWith("instagram") || c.identifier === "tiktok");
      if (besoinMedia.length && !urls.length && !docs.length) return { error: `${besoinMedia.map((c) => NOMS_RESEAUX[c.identifier] ?? c.identifier).join(", ")} exige au moins un média` };

      const baseMedias = ((await exigerIntegration(await getOrgId(), "postiz")).publicUrl || POSTIZ_URL_PUBLIQUE).replace(/\/$/, "");
      const medias: { id: string; path: string }[] = [];
      for (const d of docs) {
        try {
          const m = await documentVersPostiz(d);
          medias.push({ id: m.id, path: m.path });
        } catch (e) {
          return { error: `Fichier ${d} : ${e instanceof Error ? e.message : String(e)}` };
        }
      }
      for (const u of urls) {
        if (u.startsWith(`${baseMedias}/uploads/`)) {
          medias.push({ id: Math.random().toString(36).slice(2, 12), path: u });
          continue;
        }
        const m = await postiz<{ id: string; path: string }>("/upload-from-url", { method: "POST", body: { url: u } });
        medias.push({ id: m.id, path: m.path });
      }

      const corps = {
        type: mode === "brouillon" ? "draft" : mode === "maintenant" ? "now" : "schedule",
        shortLink: false,
        date: date.toISOString(),
        tags: [],
        posts: choisis.map((c) => ({
          integration: { id: c.id },
          value: [{ content: texteVersHtml(texte), image: medias }],
          settings: reglagesPour(c.identifier, {
            titreFacebook: s(a.titre_facebook) || undefined,
            instagramType: s(a.instagram_type) === "story" ? "story" : "post",
            tiktokConfidentialite: (s(a.tiktok_confidentialite) || undefined) as never,
          }),
        })),
      };
      const r = await postiz<unknown>("/posts", { method: "POST", body: corps });
      return {
        ok: true,
        mode,
        date: date.toISOString(),
        reseaux: choisis.map((c) => `${NOMS_RESEAUX[c.identifier] ?? c.identifier} (${c.name})`),
        medias: medias.map((m) => m.path),
        reponsePostiz: r,
        note: mode === "brouillon" ? "Brouillon créé dans Postiz : rien n'est publié. L'admin le relit dans CRM → Publier & chatbot." : undefined,
      };
    },
  },
  {
    name: "supprimer_publication",
    description: "Supprime une publication Postiz (planifiée ou brouillon) par son identifiant de groupe (champ « groupe » de calendrier_publications). Demander confirmation à l'admin avant.",
    inputSchema: { type: "object", properties: { groupe: { type: "string" } }, required: ["groupe"] },
    handler: async (a) => {
      const g = s(a.groupe);
      if (!/^[\w-]{6,80}$/.test(g)) return { error: "groupe invalide" };
      await postiz(`/posts/group/${encodeURIComponent(g)}`, { method: "DELETE" });
      return { ok: true, groupe: g };
    },
  },
  {
    name: "postiz_stats_publication",
    description: "Statistiques Postiz d'UNE publication faite via Postiz (id = champ « id » de calendrier_publications) : tous réseaux, y compris LinkedIn et TikTok quand le réseau les fournit.",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
    handler: async (a) => {
      const id = s(a.id);
      if (!/^[\w-]{6,80}$/.test(id)) return { error: "id invalide" };
      return postiz(`/analytics/post/${encodeURIComponent(id)}`);
    },
  },
  {
    name: "postiz_prochain_creneau",
    description: "Prochain créneau libre proposé par Postiz pour un canal (id de canaux_postiz, ou « facebook », « instagram »…) — utile pour planifier sans chevaucher les publications déjà prévues.",
    inputSchema: { type: "object", properties: { canal: { type: "string" } }, required: ["canal"] },
    handler: async (a) => {
      const [c] = await resoudreCanaux([s(a.canal)]);
      return { canal: `${NOMS_RESEAUX[c.identifier] ?? c.identifier} (${c.name})`, ...(await postiz<{ date: string }>(`/find-slot/${encodeURIComponent(c.id)}`)) };
    },
  },
  {
    name: "idees_contenu",
    description: "Calendrier de contenu du CRM (page Marketing) : idées, brouillons de scripts, contenus planifiés et publiés (titre, plateforme, statut, date prévue, texte). Pour ne pas refaire un sujet déjà traité.",
    inputSchema: {
      type: "object",
      properties: { statut: { type: "string", enum: ["IDEE", "BROUILLON", "PLANIFIE", "PUBLIE"] }, limite: { type: "number", description: "Défaut 50" } },
    },
    handler: async (a) => {
      const statut = s(a.statut);
      return (await prismaOrg()).db.contentPost.findMany({
        where: ["IDEE", "BROUILLON", "PLANIFIE", "PUBLIE"].includes(statut) ? { statut: statut as never } : {},
        orderBy: [{ datePrevue: "desc" }, { createdAt: "desc" }],
        take: n(a.limite, 50, 1, 200),
        select: { id: true, titre: true, plateforme: true, statut: true, datePrevue: true, contenu: true, hashtags: true, updatedAt: true },
      });
    },
  },
  {
    name: "enregistrer_script",
    description:
      "Enregistre (ou met à jour avec id) une idée ou un script de vidéo dans le calendrier de contenu du CRM (page Marketing) : titre, plateforme, statut IDEE ou BROUILLON (défaut), date prévue, texte du script (accroche, plans, texte à l'écran, légende), hashtags. Ne publie rien. Pas de prix.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "Pour modifier un contenu existant" },
        titre: { type: "string" },
        plateforme: { type: "string", enum: ["FACEBOOK", "INSTAGRAM", "GOOGLE_BUSINESS", "SITE_WEB", "AUTRE"], description: "Défaut INSTAGRAM ; TikTok/LinkedIn → AUTRE (le préciser dans le titre)" },
        statut: { type: "string", enum: ["IDEE", "BROUILLON", "PLANIFIE", "PUBLIE"], description: "Défaut BROUILLON" },
        date_prevue: { type: "string", description: "Date ISO, facultative" },
        script: { type: "string", description: "Texte complet" },
        hashtags: { type: "string" },
      },
      required: ["titre"],
    },
    handler: async (a) => {
      const titre = s(a.titre).slice(0, 200);
      const script = typeof a.script === "string" ? a.script : undefined;
      if (!titre && !s(a.id)) return { error: "titre requis" };
      if (script && contientUnPrix(script)) return { error: "Refusé : le script contient un prix (convention Exemple)." };
      const plateformes = ["FACEBOOK", "INSTAGRAM", "GOOGLE_BUSINESS", "SITE_WEB", "AUTRE"];
      const statuts = ["IDEE", "BROUILLON", "PLANIFIE", "PUBLIE"];
      const d = s(a.date_prevue) ? new Date(s(a.date_prevue)) : undefined;
      if (d && isNaN(d.getTime())) return { error: "date_prevue invalide" };
      const data = {
        ...(titre ? { titre } : {}),
        ...(plateformes.includes(s(a.plateforme)) ? { plateforme: s(a.plateforme) as never } : {}),
        ...(statuts.includes(s(a.statut)) ? { statut: s(a.statut) as never } : {}),
        ...(d ? { datePrevue: d } : {}),
        ...(script !== undefined ? { contenu: script.slice(0, 20_000) } : {}),
        ...(typeof a.hashtags === "string" ? { hashtags: a.hashtags.slice(0, 1000) } : {}),
      };
      const sel = { id: true, titre: true, plateforme: true, statut: true, datePrevue: true };
      if (s(a.id)) {
        const existe = await (await prismaOrg()).db.contentPost.findUnique({ where: { id: s(a.id) }, select: { id: true } });
        if (!existe) return { error: "contenu introuvable" };
        return { ok: true, contenu: await (await prismaOrg()).db.contentPost.update({ where: { id: s(a.id) }, data, select: sel }) };
      }
      return {
        ok: true,
        contenu: await (await prismaOrg()).db.contentPost.create({
          data: { organizationId: await getOrgId(), plateforme: "INSTAGRAM", statut: "BROUILLON", ...data, titre },
          select: sel,
        }),
      };
    },
  },
];
