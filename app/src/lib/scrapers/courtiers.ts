/**
 * Import de courtiers immobiliers depuis des sites de courtage/courtiers.
 *
 * Compatible avec les règles du projet : respecte robots.txt, borne le temps,
 * user-agent honnête, aucune source interdite (JAMAIS Google/Centris — ToS &
 * robots). On scrape UNIQUEMENT les pages dont l'URL est fournie par l'admin
 * (ex. page « Notre équipe / Nos courtiers » d'une agence). L'atome fiable est
 * le courriel : on crée un référenceur par courriel unique, à enrichir ensuite.
 */

const UA =
  "Mozilla/5.0 (compatible; BattlefieldCRM/1.0; prospection B2B)";

export interface CourtierBrut {
  nom: string | null;
  agence: string | null;
  email: string;
  phone: string | null;
  ville: string | null;
  facebook: string | null;
  instagram: string | null;
  linkedin: string | null;
  sourceUrl: string;
}

/** Courriels génériques non pertinents pour un référenceur individuel. */
const EMAILS_IGNORES = /^(no[-_.]?reply|newsletter|abonnement|webmaster|postmaster|privacy|rgpd|dpo)@/i;

async function fetchTexte(url: string, timeoutMs = 8000): Promise<string | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      redirect: "follow",
      headers: { "User-Agent": UA, Accept: "text/html,application/xhtml+xml" },
    });
    if (!res.ok) return null;
    if (!(res.headers.get("content-type") ?? "").includes("html")) return null;
    return (await res.text()).slice(0, 800_000);
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/** robots.txt : refuse seulement si Disallow: / pour tous (défaut : autorisé). */
async function autoriseScrape(origin: string): Promise<boolean> {
  const txt = await fetchRobots(`${origin}/robots.txt`);
  if (!txt) return true;
  let star = false;
  for (const brute of txt.split(/\r?\n/)) {
    const ligne = brute.replace(/#.*$/, "").trim();
    const ua = /^user-agent:\s*(.+)$/i.exec(ligne);
    if (ua) { star = ua[1].trim() === "*"; continue; }
    if (star) {
      const dis = /^disallow:\s*(.*)$/i.exec(ligne);
      if (dis && dis[1].trim() === "/") return false;
    }
  }
  return true;
}

async function fetchRobots(url: string): Promise<string | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 5000);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { "User-Agent": UA } });
    if (!res.ok) return null;
    return (await res.text()).slice(0, 100_000);
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/** Nom lisible déduit du courriel (jean.tremblay@… → « Jean Tremblay »). */
function nomDepuisEmail(email: string): string | null {
  const local = email.split("@")[0];
  if (!/[._-]/.test(local)) return null; // pas de séparation nom/prénom fiable
  const mots = local
    .split(/[._-]+/)
    .filter((m) => m.length > 1 && !/\d/.test(m));
  if (mots.length < 2) return null;
  return mots.map((m) => m[0].toUpperCase() + m.slice(1).toLowerCase()).join(" ");
}

function reseau(html: string, hote: RegExp): string | null {
  const re = new RegExp(`https?://(?:www\\.)?${hote.source}/[A-Za-z0-9_.\\-/]+`, "i");
  const m = re.exec(html);
  return m ? m[0] : null;
}

const decoder = (t: string) =>
  t.replace(/&amp;/g, "&").replace(/&#0?39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;/g, " ")
    .replace(/&eacute;/g, "é").replace(/&egrave;/g, "è").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
const texte = (h: string) => decoder(h.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " ")).replace(/[ \t]+/g, " ");

const BANNIERES = /\b(Royal LePage [A-ZÀ-Ý][\wÀ-ÿ&'.\- ]{1,40}|RE\/MAX [A-ZÀ-Ý0-9][\wÀ-ÿ&'.\- ]{1,40}|Via Capitale [A-ZÀ-Ý][\wÀ-ÿ&'.\- ]{1,30}|Sutton[\wÀ-ÿ&'.\- ]{0,40}|Proprio Direct|eXp (?:Realty|Agence immobili[èe]re)|Keller Williams [\wÀ-ÿ'.\- ]{1,30}|Engel & V[öo]lkers [\wÀ-ÿ'.\- ]{1,30}|Century 21 [\wÀ-ÿ'.\- ]{1,30})/;
const MOTS_PAS_NOM = /(courtier|contact|agence|immobili|équipe|equipe|propriét|nous|bureau|courriel|téléphone|telephone|cellulaire|mobile|direct|résidentiel|commercial)/i;

function nomPlausible(t: string | null | undefined): string | null {
  const v = (t ?? "").replace(/\s+/g, " ").trim();
  if (!v || v.length > 60 || /[@\d]/.test(v) || MOTS_PAS_NOM.test(v)) return null;
  const mots = v.split(" ");
  if (mots.length < 2 || mots.length > 5) return null;
  return mots.every((m) => /^[A-ZÀ-Ý][\p{L}'’.\-]*$/u.test(m)) ? v : null;
}

/**
 * Fiche d'un courtier sur une page d'équipe (une carte par courtier) : on lit le
 * morceau de HTML entre le courriel précédent et celui-ci (≈ la carte) pour y
 * trouver nom, téléphone (cellulaire d'abord, jamais le télécopieur), agence et ville.
 * Exporté pour les tests.
 */
export function lireFiche(morceau: string, email: string, balise = ""): Pick<CourtierBrut, "nom" | "phone" | "agence" | "ville"> {
  const attrNom = /data-(?:person-|agent-)?name="([^"]{3,60})"/i.exec(balise);
  const titres = [...morceau.matchAll(/<h[2-4][^>]*>([\s\S]{2,120}?)<\/h[2-4]>/gi)].map((m) => texte(m[1]).trim());
  const alt = [...morceau.matchAll(/<img[^>]+alt="([^"]{3,60})"/gi)].map((m) => decoder(m[1]));
  const nom = nomPlausible(attrNom && decoder(attrNom[1])) ?? titres.map(nomPlausible).find(Boolean) ?? alt.map(nomPlausible).find(Boolean) ?? nomDepuisEmail(email);

  const t = texte(morceau);
  const tel = /(\(?\d{3}\)?[\s.\-]?\d{3}[\s.\-]?\d{4})/;
  const sansFax = t.replace(/(t[ée]l[ée]copieur|fax)\s*:?\s*\(?\d{3}\)?[\s.\-]?\d{3}[\s.\-]?\d{4}/gi, " ");
  const mobile = new RegExp(`(?:mobile|cellulaire|cell\\.?)\\s*:?\\s*${tel.source}`, "i").exec(sansFax);
  const autre = tel.exec(sansFax);
  const phone = mobile ? mobile[1] : autre ? autre[1] : null;

  const classeAgence = /class="[^"]*(?:brokerage|agence|office)[^"]*"[^>]*>([\s\S]{2,200}?)<\/(?:span|div|p)>/i.exec(morceau);
  const agenceTxt = classeAgence ? texte(classeAgence[1]).trim() : null;
  const banniere = BANNIERES.exec(t);
  const agence = (agenceTxt && agenceTxt.length <= 80 ? agenceTxt : null) ?? (banniere ? banniere[1].trim() : null);

  // Ville : d'abord dans l'adresse de la fiche, sinon dans tout le texte. « Québec (Charlesbourg) » → Québec.
  const adresse = /class="[^"]*address[^"]*"[^>]*>([\s\S]{2,300}?)<\/(?:span|div|p|address)>/i.exec(morceau);
  const reVille = /(?:^|[\n,>]|\d\s)\s*([A-ZÀ-Ý][\p{L}'’\-]+(?:[ \-][A-ZÀ-Ýa-zà-ÿ][\p{L}'’\-]+){0,3})\s*(?:\([^)]{1,40}\))?,\s*(?:QC|Qc|Québec|Quebec)\b/u;
  const villeM = reVille.exec(adresse ? texte(adresse[1]) : "") ?? reVille.exec(t);
  const ville = villeM ? villeM[1].trim() : null;
  return { nom, phone, agence, ville };
}

/** Scrape une page et retourne un courtier par courriel unique trouvé. */
async function scraperPage(url: string): Promise<CourtierBrut[]> {
  let origin: string;
  let hostname: string;
  try {
    const u = new URL(url);
    origin = u.origin;
    hostname = u.hostname.replace(/^www\./, "");
  } catch {
    return [];
  }
  if (!(await autoriseScrape(origin))) return [];

  let html = await fetchTexte(url);
  // Repli : si rien trouvé, tenter une page contact du même site.
  if (html && !/@[a-z0-9.-]+\.[a-z]{2,}/i.test(html)) {
    const contact = await fetchTexte(`${origin}/contact`);
    if (contact) html = `${html}\n${contact}`;
  }
  if (!html) return [];

  const facebook = reseau(html, /facebook\.com/);
  const instagram = reseau(html, /instagram\.com/);
  const linkedin = reseau(html, /linkedin\.com/);
  const phoneM = /(\(?\d{3}\)?[\s.\-]?\d{3}[\s.\-]?\d{4})/.exec(html.replace(/<[^>]+>/g, " "));
  const phonePage = phoneM ? phoneM[1] : null;

  const emails = new Map<string, CourtierBrut>();
  const re = /[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/g;
  let m: RegExpExecArray | null;
  let finPrecedent = 0; // fin du courriel précédent : début de la carte suivante
  while ((m = re.exec(html)) !== null) {
    const email = m[0].toLowerCase();
    // Courriel dans un attribut (ex. data-email-address) : la balise entière fait partie de la fiche.
    const ouvre = html.lastIndexOf("<", m.index), ferme = html.lastIndexOf(">", m.index);
    const dansBalise = ouvre > ferme;
    const finBalise = dansBalise ? Math.max(html.indexOf(">", m.index), m.index) + 1 : m.index + m[0].length;
    const balise = dansBalise ? html.slice(ouvre, finBalise) : "";
    const debutCarte = Math.max(finPrecedent, m.index - 6000);
    if (m.index >= finPrecedent) finPrecedent = finBalise;
    if (EMAILS_IGNORES.test(email)) continue;
    if (/\.(png|jpg|jpeg|gif|webp|svg)$/i.test(email)) continue; // faux positifs (fichiers)
    if (emails.has(email)) continue;
    const fiche = lireFiche(html.slice(debutCarte, finBalise), email, balise);
    emails.set(email, {
      nom: fiche.nom,
      agence: fiche.agence ?? hostname,
      email,
      phone: fiche.phone,
      ville: fiche.ville,
      facebook,
      instagram,
      linkedin,
      sourceUrl: url,
    });
    if (emails.size >= 60) break; // borne par page
  }
  // Si la page ne liste qu'un courtier, on lui rattache le téléphone trouvé.
  if (emails.size === 1 && phonePage) {
    const seul = emails.values().next().value as CourtierBrut;
    seul.phone = seul.phone ?? phonePage;
  }
  return Array.from(emails.values());
}

/**
 * Importe depuis plusieurs URLs (séquentiel, poli). Dédoublonne par courriel
 * sur l'ensemble. L'appelant persiste et dédoublonne encore contre la base.
 */
export async function importerCourtiersDepuisSites(urls: string[]): Promise<CourtierBrut[]> {
  const { reserverScraping } = await import("@/lib/acces/quotas"); // module 13 R11 : fonction + requêtes du jour
  await reserverScraping("enrichissement_web", Math.max(1, urls.length));
  const parEmail = new Map<string, CourtierBrut>();
  for (const url of urls) {
    const cible = /^https?:\/\//i.test(url) ? url : `https://${url}`;
    try {
      const trouves = await scraperPage(cible);
      for (const c of trouves) if (!parEmail.has(c.email)) parEmail.set(c.email, c);
    } catch {
      /* page en erreur ignorée */
    }
    await new Promise((r) => setTimeout(r, 1000)); // rate limit poli (Royal LePage demande ≥ 0,5 s)
  }
  return Array.from(parEmail.values());
}
