/**
 * Note Google de l'entreprise, imprimée dans la soumission (« 5,0 sur 5 sur Google · 5 avis », avec le lien pour vérifier).
 * Lue par l'API OFFICIELLE Google Places (Place Details, « Places API (New) ») — aucune page Google n'est lue.
 *
 *  - Cache de 7 jours par organisation (réglage `avis-google`) : environ 5 appels par mois, comptés dans le plafond
 *    commun de Google Places (lib/places-quota.ts) ; plafond atteint ou erreur → dernière valeur connue, sinon rien.
 *  - Fiche : réglage `avis-google:place` (place ID) ; à défaut, pour l'organisation opératrice, trouvée UNE fois par
 *    recherche texte et acceptée SEULEMENT si son « cid » est celui du lien GOOGLE_REVIEW_URL (même fiche, jamais une
 *    autre entreprise du même nom).
 *  - Rien n'est inventé : sans note réelle (ou sous 4,0), le document n'affiche aucun avis.
 */
import { journal } from "@/lib/journal";
import { reglagesOrg } from "@/lib/reglages";
import { getIdentite } from "@/lib/organisation/parametres";
import { prisma } from "@/lib/prisma";
import { reserverAppelPlaces } from "@/lib/places-quota";
import { avisAffichable, cidDepuisLien, lienFiche, type AvisGoogle } from "@/lib/avis-google-format";

export type { AvisGoogle } from "@/lib/avis-google-format";

const CLE = "avis-google";
const CLE_PLACE = "avis-google:place";
const DUREE_CACHE_MS = 7 * 86_400_000;

interface Cache extends AvisGoogle {
  lu: string;
}

async function appelPlaces(chemin: string, init: RequestInit, champs: string): Promise<Record<string, unknown> | null> {
  const cle = process.env.GOOGLE_PLACES_API_KEY;
  if (!cle) return null;
  const u = await prisma.user.findFirst({ where: { role: "SUPERADMIN" }, select: { id: true, name: true, email: true } });
  if (!u || !(await reserverAppelPlaces(u, `avis Google (soumission) ${chemin.slice(0, 60)}`))) return null;
  const r = await fetch(`https://places.googleapis.com/v1/${chemin}`, {
    ...init,
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": cle, "X-Goog-FieldMask": champs, ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) {
    journal.warn(`[avis-google] Places ${r.status}`);
    return null;
  }
  return (await r.json()) as Record<string, unknown>;
}

/** Place ID de la fiche de l'organisation (réglage, sinon découverte vérifiée par cid pour l'opératrice). */
async function placeId(): Promise<string | null> {
  const reglages = await reglagesOrg();
  const connu = await reglages.lire(CLE_PLACE);
  if (connu) return connu;
  const identite = await getIdentite();
  const cid = identite.marque.operatrice ? cidDepuisLien(process.env.GOOGLE_REVIEW_URL) : null;
  if (!cid) return null;
  const rep = await appelPlaces(
    "places:searchText",
    { method: "POST", body: JSON.stringify({ textQuery: `${identite.nom} ${identite.ville ?? "Québec"}`, languageCode: "fr" }) },
    "places.id,places.googleMapsUri",
  );
  const places = (rep?.places as { id?: string; googleMapsUri?: string }[] | undefined) ?? [];
  const trouve = places.find((p) => p.id && cidDepuisLien(p.googleMapsUri) === cid);
  if (!trouve?.id) return null;
  await reglages.ecrire(CLE_PLACE, trouve.id);
  return trouve.id;
}

/** Note Google de l'organisation active (cache 7 jours). null = rien à afficher. */
export async function avisGoogle(maintenant = new Date()): Promise<AvisGoogle | null> {
  const reglages = await reglagesOrg();
  let cache: Cache | null = null;
  try {
    const brut = await reglages.lire(CLE);
    cache = brut ? (JSON.parse(brut) as Cache) : null;
  } catch {
    cache = null;
  }
  if (cache && maintenant.getTime() - new Date(cache.lu).getTime() < DUREE_CACHE_MS) return avisAffichable(cache) ? cache : null;

  try {
    const id = await placeId();
    if (!id) return avisAffichable(cache) ? cache : null;
    const rep = await appelPlaces(`places/${encodeURIComponent(id)}`, { method: "GET" }, "rating,userRatingCount,googleMapsUri");
    if (!rep) return avisAffichable(cache) ? cache : null;
    const frais: Cache = {
      note: Number(rep.rating),
      nombre: Number(rep.userRatingCount ?? 0),
      lien: lienFiche(rep.googleMapsUri as string | undefined) ?? "",
      lu: maintenant.toISOString(),
    };
    await reglages.ecrire(CLE, JSON.stringify(frais));
    return avisAffichable(frais) ? frais : null;
  } catch (e) {
    journal.warn("[avis-google] lecture impossible", e);
    return avisAffichable(cache) ? cache : null;
  }
}
