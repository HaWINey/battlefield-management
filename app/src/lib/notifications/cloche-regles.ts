/** Cloche des notifications (2026-12-13) : règles pures, sans base de données. */

export const TYPES_NOTIF = ["alerte", "lead", "tache", "scan"] as const;
export type TypeNotif = (typeof TYPES_NOTIF)[number];

export const LIBELLE_TYPE_NOTIF: Record<TypeNotif, string> = {
  alerte: "Alertes (les mêmes que les textos : réponses de clients, signatures, approbations, RDV, accidents…)",
  lead: "Nouveaux leads",
  tache: "Tâches qu'un collègue m'assigne",
  scan: "Reçus du terrain ou du courriel à valider (scanner de factures, une fois par heure au plus)",
};

const RE_URL = /https?:\/\/[^\s)]+/g;

/**
 * Texte d'une alerte (texto) → notification : le premier lien du CRM devient `href` (chemin interne seulement), les
 * liens sont retirés du texte, la première ligne fait le titre (120 caractères), le reste le corps (300).
 */
export function depuisTexteAlerte(texte: string, base: string): { titre: string; corps: string | null; href: string | null } {
  let href: string | null = null;
  const origine = base.replace(/\/$/, "");
  for (const u of texte.match(RE_URL) ?? []) {
    if (u.startsWith(`${origine}/`)) { href = u.slice(origine.length).replace(/[.,;]+$/, ""); break; }
  }
  const propre = texte.replace(RE_URL, "").replace(/[ \t]+/g, " ").replace(/\s*[:→-]\s*$/gm, "").trim();
  const [premiere, ...reste] = propre.split("\n").map((l) => l.trim()).filter(Boolean);
  const titre = (premiere ?? "Alerte").slice(0, 120);
  const suite = [(premiere ?? "").slice(120), ...reste].filter(Boolean).join(" ").slice(0, 300);
  return { titre, corps: suite || null, href };
}

/** Chemin interne sûr (« /… », jamais « // » ni un autre site). */
export function hrefSur(href: string | null | undefined): string | null {
  return href && href.startsWith("/") && !href.startsWith("//") ? href.slice(0, 500) : null;
}

export function lireTypesCoupes(brut: string | null): TypeNotif[] {
  try {
    const t = JSON.parse(brut ?? "[]");
    return Array.isArray(t) ? TYPES_NOTIF.filter((x) => t.includes(x)) : [];
  } catch {
    return [];
  }
}
