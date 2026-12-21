/**
 * Chat d'équipe — règles pures (aucun accès base) : mentions, noms de canaux, réactions.
 *
 * Une mention est stockée dans le texte sous la forme `<@idUtilisateur>` (jamais le nom : un
 * changement de nom ne casse pas l'ancien message). L'écran l'affiche « @Nom ».
 */

export const TEXTE_MAX = 8000;
export const NOM_CANAL_MAX = 40;
export const SUJET_MAX = 200;
export const PJ_MAX = 10;

/** Réactions proposées (liste fermée : rien d'arbitraire n'est stocké). */
export const EMOJIS = ["👍", "✅", "❤️", "😂", "🎉", "👀", "🙏", "🔥", "😮", "😢"] as const;
export type Emoji = (typeof EMOJIS)[number];
export const estEmoji = (e: unknown): e is Emoji => typeof e === "string" && (EMOJIS as readonly string[]).includes(e);

const RE_MENTION = /<@([a-z0-9]{8,40})>/g;

/** Identifiants mentionnés, sans doublon, dans l'ordre d'apparition. */
export function mentionsDe(texte: string): string[] {
  const vus = new Set<string>();
  for (const m of texte.matchAll(RE_MENTION)) vus.add(m[1]);
  return [...vus];
}

/** Remplace les mentions par « @Nom » (texte des notifications, courriels). Inconnu → « @quelqu'un ». */
export function texteLisible(texte: string, noms: Map<string, string>): string {
  return texte.replace(RE_MENTION, (_, id: string) => `@${noms.get(id) ?? "quelqu'un"}`);
}

/**
 * Écran → stockage : chaque « @Nom » choisi dans la liste devient `<@id>`. Les noms les plus longs
 * d'abord (« @Marc-André » avant « @Marc »), et seulement en début de mot.
 */
export function encoderMentions(texte: string, choisis: { id: string; name: string }[]): string {
  const tri = [...choisis].sort((a, b) => b.name.length - a.name.length);
  let r = texte;
  for (const u of tri) {
    const motif = new RegExp(`(^|[\\s(])@${u.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "gu");
    r = r.replace(motif, (_, avant: string) => `${avant}<@${u.id}>`);
  }
  return r;
}

/** Texte d'un message : espaces de fin retirés, borné. Vide (sans pièce jointe) → null. */
export function nettoyerTexte(texte: unknown): string | null {
  if (typeof texte !== "string") return null;
  const t = texte.replace(/\s+$/u, "").replace(/^\s*\n/u, "");
  if (t.length > TEXTE_MAX) return null;
  return t;
}

/** « Chantiers 2026 » → « chantiers-2026 » (minuscules, accents gardés, tirets). Invalide → null. */
export function nomCanal(brut: unknown): string | null {
  if (typeof brut !== "string") return null;
  const n = brut
    .trim()
    .replace(/^#/, "")
    .toLocaleLowerCase("fr-CA")
    .replace(/[\s_]+/gu, "-")
    .replace(/[^\p{L}\p{N}-]/gu, "")
    .replace(/-{2,}/g, "-")
    .replace(/^-|-$/g, "");
  return n.length >= 1 && n.length <= NOM_CANAL_MAX ? n : null;
}

/** Morceaux d'un texte à afficher : texte brut, lien, mention. (Aucun HTML n'est jamais injecté.) */
export type Morceau = { t: "texte"; v: string } | { t: "lien"; v: string } | { t: "mention"; id: string };

const RE_MORCEAUX = /<@([a-z0-9]{8,40})>|(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]'])/g;

export function morceaux(texte: string): Morceau[] {
  const r: Morceau[] = [];
  let i = 0;
  for (const m of texte.matchAll(RE_MORCEAUX)) {
    if (m.index! > i) r.push({ t: "texte", v: texte.slice(i, m.index) });
    if (m[1]) r.push({ t: "mention", id: m[1] });
    else r.push({ t: "lien", v: m[2] });
    i = m.index! + m[0].length;
  }
  if (i < texte.length) r.push({ t: "texte", v: texte.slice(i) });
  return r;
}
