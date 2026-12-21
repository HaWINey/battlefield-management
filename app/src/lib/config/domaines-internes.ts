/**
 * Domaines de courriel de l'entreprise elle-même (boîte d'envoi, domaine du CRM) — filtre technique, pas une identité
 * affichée. Variable DOMAINES_INTERNES (liste séparée par des virgules), sinon l'hôte de SITE_URL, sinon le domaine
 * fictif de l'exemple.
 */
const DEFAUT = ["exemple-construction.ca"];

function hote(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase() || null;
  } catch {
    return null;
  }
}

export function domainesInternes(): string[] {
  const liste = (process.env.DOMAINES_INTERNES ?? "")
    .split(",")
    .map((d) => d.trim().toLowerCase().replace(/^@/, ""))
    .filter(Boolean);
  if (liste.length) return liste;
  const h = hote(process.env.SITE_URL);
  return h ? [h] : DEFAUT;
}

/** Hôte du site public de l'entreprise (SITE_URL, sans « www. »), sinon le domaine fictif de l'exemple. */
export function hoteSitePublic(): string {
  return hote(process.env.SITE_URL) ?? DEFAUT[0];
}

/** Vrai si `url` est une page https du site public de l'entreprise (avec ou sans « www. »). */
export function estUrlSitePublic(url: string): boolean {
  const h = hoteSitePublic().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`^https:\\/\\/(www\\.)?${h}(\\/|$)`, "i").test(url);
}
