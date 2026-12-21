/**
 * Catalogue Patrick Morin (patrickmorin.com) — L'admin, 2026-11-08. Code PUR (testé).
 * Source autorisée : robots.txt permet les fiches produits (seuls /catalog/, la recherche et les comparaisons
 * sont interdits) et le plan du site les liste. Aucune protection contournée : pages publiques, rythme lent.
 * Données lues : le bloc schema.org « Product » (nom, SKU, marque, catégorie, image, prix, disponibilité)
 * et, dans le bloc principal du produit seulement, le prix régulier quand il y a un spécial.
 */

export const PM_SITEMAPS = [
  "https://patrickmorin.com/media/sitemap/sitemap_fr-1-1.xml",
  "https://patrickmorin.com/media/sitemap/sitemap_fr-1-2.xml",
  "https://patrickmorin.com/media/sitemap/sitemap_fr-1-3.xml",
];

/** Chemins interdits par robots.txt (vérifiés au démarrage de l'import). */
export const PM_INTERDITS = [/\/catalogsearch\//, /\/catalog\/product_compare\//, /\/catalog\/category\/view\//, /\/catalog\/product\/view\//, /^\/catalog\//];

/** Une URL de fiche produit se termine par le SKU (« …-1916227 »). */
export function estFicheProduit(url: string): boolean {
  try {
    const u = new URL(url);
    return u.hostname.endsWith("patrickmorin.com") && /^\/fr\/[a-z0-9-]+-\d{5,}$/.test(u.pathname) && !PM_INTERDITS.some((r) => r.test(u.pathname));
  } catch {
    return false;
  }
}

/**
 * Mots-clés des produits utiles à Exemple (rénovation, construction, terrassement). Le catalogue n'est pas
 * importé au complet (outillage de jardin, décoration, électroménagers… exclus) : demande de l'admin.
 */
const UTILES = [
  "gypse", "joint", "compose", "platre", "colombage", "epinette", "contreplaque", "osb", "bois", "madrier", "planche", "pin", "cedre", "lambris", "moulure", "plinthe", "cadrage",
  "ceramique", "carreau", "tuile", "mosaique", "coulis", "mortier", "ciment-colle", "membrane", "schluter", "kerdi", "ditra", "nez-de-marche",
  "ciment", "beton", "sonotube", "armature", "treillis", "sable", "pierre", "gravier", "pave", "bloc", "geotextile", "polymere", "bordure",
  "plancher", "vinyle", "stratifie", "sous-couche", "seuil", "bois-franc",
  "peinture", "appret", "teinture", "scellant", "silicone", "calfeutr", "adhesif", "colle",
  "isolant", "laine", "polystyrene", "uretha", "pare-vapeur", "pare-air", "tyvek", "bardeau", "solin", "gouttiere", "revetement", "soffite", "fascia",
  "vis", "clou", "ancrage", "equerre", "etrier", "boulon", "tire-fond", "agrafe",
  "plomberie", "robinet", "toilette", "lavabo", "vanite", "evier", "drain", "renvoi", "pex", "abs", "cuivre", "raccord", "valve", "douche", "baignoire", "bain", "chauffe-eau", "pompe",
  "electri", "fil", "cable", "prise", "interrupteur", "disjoncteur", "boite-electrique", "luminaire", "encastre", "ventilateur", "hotte", "thermostat", "plinthe-chauffante",
  "porte", "fenetre", "poignee", "serrure", "charniere", "armoire", "comptoir", "tablette", "quincaillerie",
  "escalier", "rampe", "balustrade", "patio", "terrasse", "cloture", "poteau",
];

export function produitUtile(url: string): boolean {
  const slug = (() => {
    try {
      return new URL(url).pathname.toLowerCase();
    } catch {
      return url.toLowerCase();
    }
  })();
  // Mots du slug : « sapin » ne doit pas passer pour « pin », ni « profil » pour « fil ».
  const mots = slug.split(/[^a-z0-9]+/).filter(Boolean);
  const tirets = `-${mots.join("-")}-`;
  return UTILES.some((m) =>
    m.includes("-") ? tirets.includes(`-${m}`) : m.length <= 4 ? mots.includes(m) : mots.some((w) => w.startsWith(m)),
  );
}

export interface FicheProduit {
  sku: string;
  nomProduit: string;
  marque: string | null;
  categorie: string | null;
  url: string;
  imageUrl: string | null;
  prix: number | null;
  prixRegulier: number | null;
  enSpecial: boolean;
  disponible: boolean | null;
}

const decoder = (t: string) =>
  t.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&nbsp;| /g, " ").replace(/\s+/g, " ").trim();

function nombre(v: unknown): number | null {
  const n = typeof v === "number" ? v : Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 10000) / 10000 : null;
}

/** Lit une fiche produit Patrick Morin. null si la page n'a pas de bloc « Product » lisible. */
export function lireFichePatrickMorin(html: string, url: string): FicheProduit | null {
  let produit: Record<string, unknown> | null = null;
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try {
      const j = JSON.parse(m[1]);
      for (const o of Array.isArray(j) ? j : [j]) if (o && o["@type"] === "Product") produit = o;
    } catch {
      /* bloc illisible : on passe au suivant */
    }
    if (produit) break;
  }
  if (!produit) return null;
  let offre = (Array.isArray(produit.offers) ? produit.offers[0] : produit.offers) as Record<string, unknown> | undefined;
  // Offre groupée (produits vendus au pied, en plusieurs formats…) : prix le plus bas, sinon la 1re offre.
  if (offre?.["@type"] === "AggregateOffer") {
    const sous = Array.isArray(offre.offers) ? (offre.offers[0] as Record<string, unknown>) : undefined;
    offre = { ...sous, url: sous?.url ?? offre.url, price: offre.lowPrice ?? sous?.price, availability: sous?.availability ?? offre.availability };
  }
  const sku = String(produit.sku ?? "").trim();
  const nom = decoder(String(produit.name ?? ""));
  if (!sku || !nom) return null;
  const prix = nombre(offre?.price);
  // Prix régulier : seulement dans le bloc principal du produit (la page liste aussi des produits suggérés).
  let prixRegulier: number | null = null;
  const debut = html.indexOf("product-info-main");
  if (debut >= 0) {
    const bloc = html.slice(debut, debut + 15000);
    const ancien = /data-price-amount="([\d.]+)"\s+data-price-type="oldPrice"/.exec(bloc) ?? /data-price-type="oldPrice"[^>]*data-price-amount="([\d.]+)"/.exec(bloc);
    prixRegulier = ancien ? nombre(ancien[1]) : null;
  }
  const enSpecial = prixRegulier !== null && prix !== null && prixRegulier > prix;
  const marque = (produit.brand as { name?: string } | undefined)?.name;
  const image = Array.isArray(produit.image) ? produit.image[0] : produit.image;
  const dispo = String(offre?.availability ?? "");
  return {
    sku,
    nomProduit: nom.slice(0, 300),
    marque: marque ? decoder(String(marque)).slice(0, 120) : null,
    categorie: produit.category ? decoder(String(produit.category)).slice(0, 200) : null,
    url: String(offre?.url ?? url).replace(/\\\//g, "/"),
    imageUrl: image ? String(image).split("?")[0] : null,
    prix,
    prixRegulier: enSpecial ? prixRegulier : null,
    enSpecial,
    disponible: dispo ? /InStock|LimitedAvailability/i.test(dispo) : null,
  };
}
