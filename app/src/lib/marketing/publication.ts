/**
 * Publications via le connecteur MCP — calculs PURS (testés) : texte → HTML Postiz, garde « pas de prix »,
 * réglages par réseau, classement des performances.
 */

/** Postiz stocke le texte en paragraphes HTML (<p>…</p>). */
export function texteVersHtml(texte: string): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return texte
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.trimEnd())
    .reduce<string[]>((acc, l) => {
      // Lignes vides consécutives → un seul paragraphe vide (espacement conservé, sans excès).
      if (l === "" && (acc.length === 0 || acc[acc.length - 1] === "")) return acc;
      acc.push(l);
      return acc;
    }, [])
    .map((l) => `<p>${esc(l)}</p>`)
    .join("")
    .replace(/(<p><\/p>)+$/, "");
}

/**
 * Convention Exemple : JAMAIS de prix dans une publication. Détecte un montant en dollars
 * (« 2 500 $ », « $2500 », « 45$/pi² », « 1,5 k$ »), pas les autres nombres (années, téléphone, licence RBQ).
 */
export function contientUnPrix(texte: string): boolean {
  return /\d[\d\s.,  ]*\s?(k\s?)?\$|\$\s?\d|\d\s?(dollars?|piastres?)\b/i.test(texte);
}

export type ReseauPostiz = "facebook" | "instagram" | "instagram-standalone" | "linkedin" | "linkedin-page" | "tiktok" | string;

export interface OptionsReseau {
  titreFacebook?: string;
  instagramType?: "post" | "story";
  tiktokConfidentialite?: "SELF_ONLY" | "PUBLIC_TO_EVERYONE" | "MUTUAL_FOLLOW_FRIENDS" | "FOLLOWER_OF_CREATOR";
}

/** Réglages Postiz (« settings ») attendus pour chaque réseau. */
export function reglagesPour(reseau: ReseauPostiz, o: OptionsReseau = {}): Record<string, unknown> {
  if (reseau === "facebook") return { __type: "facebook", post_type: "post", ...(o.titreFacebook ? { title: o.titreFacebook } : {}) };
  if (reseau.startsWith("instagram")) return { __type: reseau, post_type: o.instagramType ?? "post" };
  if (reseau === "tiktok") {
    return {
      __type: "tiktok",
      title: "",
      privacy_level: o.tiktokConfidentialite ?? "SELF_ONLY",
      duet: false,
      stitch: false,
      comment: true,
      autoAddMusic: "no",
      brand_content_toggle: false,
      brand_organic_toggle: false,
      video_made_with_ai: false,
      content_posting_method: "DIRECT_POST",
    };
  }
  return { __type: reseau };
}

export interface PerfPublication {
  reseau: "facebook" | "instagram";
  id: string;
  date: string;
  type: string;
  texte: string;
  lien: string | null;
  vues: number | null;
  portee: number | null;
  interactions: number | null;
  jaime: number | null;
  commentaires: number | null;
  partages: number | null;
  enregistrements: number | null;
  clics: number | null;
  tempsMoyenVisionnementS: number | null;
}

export type TriPerf = "vues" | "portee" | "interactions" | "date" | "taux";

/** Taux d'interaction = interactions ÷ portée (null si portée inconnue ou nulle). */
export function tauxInteraction(p: Pick<PerfPublication, "interactions" | "portee">): number | null {
  if (!p.portee || p.interactions === null) return null;
  return Math.round((p.interactions / p.portee) * 1000) / 1000;
}

export function trierPerf(liste: PerfPublication[], tri: TriPerf): PerfPublication[] {
  const v = (p: PerfPublication): number =>
    tri === "vues" ? p.vues ?? -1 : tri === "portee" ? p.portee ?? -1 : tri === "interactions" ? p.interactions ?? -1 : tri === "taux" ? tauxInteraction(p) ?? -1 : Date.parse(p.date) || 0;
  return [...liste].sort((a, b) => v(b) - v(a));
}

/** Résumé par type de publication (Reel, image, carrousel…) : moyenne des vues, portée, interactions. */
export function resumeParType(liste: PerfPublication[]) {
  const groupes = new Map<string, PerfPublication[]>();
  for (const p of liste) groupes.set(`${p.reseau}:${p.type}`, [...(groupes.get(`${p.reseau}:${p.type}`) ?? []), p]);
  const moy = (xs: (number | null)[]) => {
    const n = xs.filter((x): x is number => x !== null);
    return n.length ? Math.round(n.reduce((a, b) => a + b, 0) / n.length) : null;
  };
  return [...groupes.entries()].map(([cle, ps]) => ({
    reseau: cle.split(":")[0],
    type: cle.split(":")[1],
    publications: ps.length,
    vuesMoyennes: moy(ps.map((p) => p.vues)),
    porteeMoyenne: moy(ps.map((p) => p.portee)),
    interactionsMoyennes: moy(ps.map((p) => p.interactions)),
  }));
}
