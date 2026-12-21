/**
 * Recherche de partenaires (designers, courtiers…) par l'API OFFICIELLE Google
 * Places (Text Search, « Places API (New) »). Aucune page Google n'est lue.
 * Payant à l'appel : chaque page de 20 résultats = 1 appel, compté AVANT d'être
 * fait (lib/places-quota.ts). Google Places ne donne PAS de courriel : il est
 * cherché ensuite sur le site de l'entreprise (lib/actions/partenaires-web.ts).
 */

const ENDPOINT = "https://places.googleapis.com/v1/places:searchText";
const CHAMPS = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.nationalPhoneNumber",
  "places.websiteUri",
  "places.businessStatus",
  "nextPageToken",
].join(",");

export interface PlaceBrut {
  placeId: string;
  nom: string;
  adresse: string | null;
  ville: string | null;
  telephone: string | null;
  site: string | null;
}

interface ReponsePlaces {
  places?: {
    id?: string;
    displayName?: { text?: string };
    formattedAddress?: string;
    nationalPhoneNumber?: string;
    websiteUri?: string;
    businessStatus?: string;
  }[];
  nextPageToken?: string;
  error?: { message?: string };
}

/** « 123 rue X, Lévis, QC G6V 1A1, Canada » → « Lévis » (avant-dernier segment utile). */
export function villeDepuisAdresse(adresse: string | null | undefined): string | null {
  if (!adresse) return null;
  const morceaux = adresse.split(",").map((m) => m.trim()).filter(Boolean);
  const sansPays = morceaux.filter((m) => !/^canada$/i.test(m));
  // Le segment province + code postal (« QC G6V 1A1 ») est le dernier : la ville le précède.
  // (dernier segment qui ressemble à « QC » / « QC G1R 1N4 » : la ville « Québec » seule n'en est pas un).
  const estProvince = (m: string) => /^(QC|Québec|Quebec)(\s+[A-Z]\d[A-Z]\s?\d[A-Z]\d)?$/i.test(m) && /^QC\b|\d/i.test(m);
  let iProvince = -1;
  sansPays.forEach((m, i) => { if (estProvince(m)) iProvince = i; });
  const ville = iProvince > 0 ? sansPays[iProvince - 1] : sansPays.length >= 2 ? sansPays[sansPays.length - 2] : null;
  return ville && !/\d{2,}/.test(ville) ? ville : null;
}

export function convertirPlaces(rep: ReponsePlaces): PlaceBrut[] {
  return (rep.places ?? [])
    .filter((p) => p.id && p.displayName?.text && p.businessStatus !== "CLOSED_PERMANENTLY")
    .map((p) => ({
      placeId: p.id!,
      nom: p.displayName!.text!.trim(),
      adresse: p.formattedAddress ?? null,
      ville: villeDepuisAdresse(p.formattedAddress),
      telephone: p.nationalPhoneNumber ?? null,
      site: p.websiteUri ?? null,
    }));
}

/**
 * Une page de résultats. `avantAppel` est appelé juste avant chaque requête
 * (comptage du quota) : s'il renvoie false, on s'arrête sans appeler Google.
 */
export async function rechercherPlaces(opts: {
  requete: string;
  cle: string;
  pagesMax: number;
  avantAppel: () => Promise<boolean>;
  fetchFn?: typeof fetch;
}): Promise<{ places: PlaceBrut[]; appels: number; arretQuota: boolean }> {
  const { reserverScraping } = await import("@/lib/acces/quotas"); // module 13 R11 : fonction + requêtes du jour
  await reserverScraping("enrichissement_web", opts.pagesMax);
  const f = opts.fetchFn ?? fetch;
  const places: PlaceBrut[] = [];
  let pageToken: string | undefined;
  let appels = 0;
  for (let page = 0; page < Math.min(3, Math.max(1, opts.pagesMax)); page++) {
    if (!(await opts.avantAppel())) return { places, appels, arretQuota: true };
    appels++;
    const res = await f(ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": opts.cle,
        "X-Goog-FieldMask": CHAMPS,
      },
      body: JSON.stringify({
        textQuery: opts.requete,
        languageCode: "fr",
        regionCode: "CA",
        pageSize: 20,
        ...(pageToken ? { pageToken } : {}),
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await res.json().catch(() => ({}))) as ReponsePlaces;
    if (!res.ok) throw new Error(`Google Places a refusé la recherche (${res.status}) : ${json.error?.message ?? "erreur inconnue"}`);
    places.push(...convertirPlaces(json));
    pageToken = json.nextPageToken;
    if (!pageToken) break;
  }
  return { places, appels, arretQuota: false };
}
