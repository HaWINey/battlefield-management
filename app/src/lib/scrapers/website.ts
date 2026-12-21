/**
 * Enrichissement web des leads d'entreprises : découvre le site officiel à
 * partir du domaine du courriel (JAMAIS via un moteur de recherche — respect de
 * la contrainte « pas de scraping Google ») puis lit la page d'accueil (repli
 * sur une page contact) pour en extraire les liens de réseaux sociaux.
 *
 * Best-effort : robots.txt respecté, requêtes bornées en temps, toute erreur
 * (site mort, timeout, HTML illisible) retombe sur null. Aucune dépendance
 * externe — parsing par regex sur les attributs href.
 */

const UA =
  "Mozilla/5.0 (compatible; BattlefieldCRM/1.0; prospection B2B)";

/** Domaines de courriel personnels/FAI : ne révèlent pas de site d'entreprise. */
export const DOMAINES_GENERIQUES = new Set([
  "gmail.com", "gmail.ca", "googlemail.com",
  "hotmail.com", "hotmail.ca", "hotmail.fr",
  "outlook.com", "outlook.fr", "live.com", "live.ca", "msn.com",
  "yahoo.com", "yahoo.ca", "yahoo.fr", "ymail.com",
  "icloud.com", "me.com", "mac.com", "aol.com",
  "protonmail.com", "proton.me",
  "videotron.ca", "videotron.com", "bell.net", "sympatico.ca",
  "globetrotter.net", "cgocable.ca", "telus.net", "cogeco.ca",
  "gmx.com", "mail.com",
]);

export interface InfoWeb {
  website: string | null;
  facebook: string | null;
  instagram: string | null;
  linkedin: string | null;
}

const VIDE: InfoWeb = { website: null, facebook: null, instagram: null, linkedin: null };

/** Domaine d'entreprise déduit d'un courriel, ou null si générique/invalide. */
export function domaineDepuisEmail(email: string | null | undefined): string | null {
  const parts = (email ?? "").trim().toLowerCase().split("@");
  if (parts.length !== 2) return null;
  const domaine = parts[1].replace(/[>).,;\s]+$/, "").trim();
  if (!domaine.includes(".") || DOMAINES_GENERIQUES.has(domaine)) return null;
  return domaine;
}

/** Récupère le texte d'une URL (timeout, UA réaliste). null sur toute erreur. */
async function fetchTexte(
  url: string,
  { timeoutMs = 8000, htmlSeulement = true }: { timeoutMs?: number; htmlSeulement?: boolean } = {},
): Promise<string | null> {
  const ctrl = new AbortController();
  const minuteur = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      redirect: "follow",
      headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml,text/plain" },
    });
    if (!res.ok) return null;
    if (htmlSeulement && !(res.headers.get("content-type") ?? "").includes("html")) return null;
    // Borne la taille pour ne pas avaler une page géante.
    return (await res.text()).slice(0, 600_000);
  } catch {
    return null;
  } finally {
    clearTimeout(minuteur);
  }
}

/** Vrai si robots.txt n'interdit pas la racine à tous les robots (défaut : autorisé). */
async function autoriseScrape(origin: string): Promise<boolean> {
  const txt = await fetchTexte(`${origin}/robots.txt`, { timeoutMs: 5000, htmlSeulement: false });
  if (!txt) return true;
  let dansStar = false;
  for (const brute of txt.split(/\r?\n/)) {
    const ligne = brute.replace(/#.*$/, "").trim();
    const ua = /^user-agent:\s*(.+)$/i.exec(ligne);
    if (ua) {
      dansStar = ua[1].trim() === "*";
      continue;
    }
    if (dansStar) {
      const dis = /^disallow:\s*(.*)$/i.exec(ligne);
      if (dis && dis[1].trim() === "/") return false;
    }
  }
  return true;
}

/** Toutes les valeurs href absolues d'un HTML. */
function liensDe(html: string): string[] {
  const out: string[] = [];
  const re = /href\s*=\s*["']([^"']+)["']/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    if (/^https?:\/\//i.test(m[1])) out.push(m[1]);
  }
  return out;
}

/** Classe une liste d'URLs en liens Facebook / Instagram / LinkedIn. */
function classifierReseaux(urls: string[]): Omit<InfoWeb, "website"> {
  let facebook: string | null = null;
  let instagram: string | null = null;
  let linkedin: string | null = null;

  const ignorerFb = new Set(["sharer", "sharer.php", "share.php", "plugins", "tr", "dialog", "login", "pages", "profile.php", "people", "groups", "events", "photo", "watch"]);
  const ignorerIg = new Set(["p", "reel", "reels", "explore", "accounts", "stories", "tv"]);

  for (const brute of urls) {
    let u: URL;
    try {
      u = new URL(brute);
    } catch {
      continue;
    }
    const host = u.hostname.replace(/^www\./i, "").toLowerCase();
    const segs = u.pathname.split("/").filter(Boolean);

    if (!facebook && (host === "facebook.com" || host === "fb.com" || host === "m.facebook.com" || host === "fb.me")) {
      const seg = segs[0]?.toLowerCase();
      if (seg === "profile.php" && u.searchParams.get("id")) {
        facebook = `https://facebook.com/profile.php?id=${u.searchParams.get("id")}`;
      } else if (seg && !ignorerFb.has(seg)) {
        facebook = `https://facebook.com/${segs[0]}`;
      }
    }
    if (!instagram && (host === "instagram.com" || host === "instagr.am")) {
      const seg = segs[0]?.toLowerCase();
      if (seg && !ignorerIg.has(seg)) instagram = `https://instagram.com/${segs[0]}`;
    }
    if (!linkedin && host === "linkedin.com") {
      const a = segs[0]?.toLowerCase();
      if ((a === "company" || a === "in" || a === "pub" || a === "showcase") && segs[1]) {
        linkedin = `https://linkedin.com/${segs[0]}/${segs[1]}`;
      }
    }
  }
  return { facebook, instagram, linkedin };
}

/**
 * Enrichit un lead : trouve le site (existant ou déduit du courriel), vérifie
 * robots.txt, puis extrait les réseaux sociaux de l'accueil (repli /contact).
 */
export async function enrichirSiteWeb(input: {
  website?: string | null;
  email?: string | null;
}): Promise<InfoWeb> {
  const { reserverScraping } = await import("@/lib/acces/quotas"); // module 13 R11 : fonction + requêtes du jour
  await reserverScraping("enrichissement_web");
  let base = input.website?.trim() || null;
  if (!base) {
    const dom = domaineDepuisEmail(input.email);
    if (dom) base = `https://${dom}`;
  }
  if (!base) return { ...VIDE, website: input.website ?? null };
  if (!/^https?:\/\//i.test(base)) base = `https://${base}`;

  let origin: string;
  try {
    origin = new URL(base).origin;
  } catch {
    return { ...VIDE, website: input.website ?? null };
  }

  if (!(await autoriseScrape(origin))) return { ...VIDE, website: input.website ?? base };

  const accueil = await fetchTexte(base);
  const siteJoignable = accueil ?? (await fetchTexte(origin));
  let reseaux = siteJoignable ? classifierReseaux(liensDe(siteJoignable)) : { facebook: null, instagram: null, linkedin: null };

  // Repli sur une page contact si aucun réseau trouvé sur l'accueil.
  if (siteJoignable && !reseaux.facebook && !reseaux.instagram && !reseaux.linkedin) {
    for (const chemin of ["/contact", "/contactez-nous", "/nous-joindre", "/coordonnees"]) {
      const page = await fetchTexte(`${origin}${chemin}`, { timeoutMs: 6000 });
      if (!page) continue;
      const r = classifierReseaux(liensDe(page));
      if (r.facebook || r.instagram || r.linkedin) {
        reseaux = r;
        break;
      }
    }
  }

  return {
    website: siteJoignable ? base : input.website ?? null,
    ...reseaux,
  };
}
