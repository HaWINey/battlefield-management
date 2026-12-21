/**
 * Widgets (vague 18) — petites aides PURES partagées par les catalogues et l'affichage : montants, durées, périodes en
 * heure de Québec, texte court, prénom + ville. Aucun accès à la base : importable par un composant client.
 */
import { aujourdhuiQuebec, debutJourQuebec, decalerJour, lundiDe } from "@/lib/fuseau-quebec";
import type { CategorieWidget } from "./types";

const nbsp = " ";

/** Montant en dollars : « 1 234 $ » (sans cents par défaut), ou court « 12,3 k$ » / « 1,2 M$ ». */
export function montant(n: number | string | null | undefined, opts: { court?: boolean; cents?: boolean } = {}): string {
  const v = typeof n === "string" ? Number(n) : n ?? 0;
  const x = Number.isFinite(v) ? (v as number) : 0;
  const abs = Math.abs(x);
  if (opts.court && abs >= 1_000_000) return `${(x / 1_000_000).toLocaleString("fr-CA", { maximumFractionDigits: 1 })}${nbsp}M$`;
  if (opts.court && abs >= 10_000) return `${(x / 1000).toLocaleString("fr-CA", { maximumFractionDigits: 1 })}${nbsp}k$`;
  const d = opts.cents ? 2 : 0;
  return `${x.toLocaleString("fr-CA", { minimumFractionDigits: d, maximumFractionDigits: d })}${nbsp}$`.replace(/ /g, nbsp);
}

/** Durée en minutes → « 45 min », « 2 h », « 2 h 05 ». Négative ou invalide : « 0 min ». */
export function duree(minutes: number | null | undefined): string {
  const m = Math.max(0, Math.round(Number.isFinite(minutes as number) ? (minutes as number) : 0));
  if (m < 60) return `${m}${nbsp}min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h}${nbsp}h${nbsp}${String(r).padStart(2, "0")}` : `${h}${nbsp}h`;
}

/** Heures décimales → « 7,5 h ». */
export function heures(h: number | null | undefined): string {
  const v = Number.isFinite(h as number) ? (h as number) : 0;
  return `${v.toLocaleString("fr-CA", { maximumFractionDigits: 1 })}${nbsp}h`;
}

export type Periode = "jour" | "semaine" | "mois";

export const CHOIX_PERIODE: { valeur: Periode; libelle: string }[] = [
  { valeur: "jour", libelle: "Aujourd'hui" },
  { valeur: "semaine", libelle: "Cette semaine" },
  { valeur: "mois", libelle: "Ce mois" },
];

/**
 * Bornes d'INSTANTS [debut, fin[ de « aujourd'hui / cette semaine (lundi → lundi) / ce mois » en heure de Québec, et le
 * libellé. Valeur inconnue → jour.
 */
export function periodeQuebec(periode: string, maintenant: Date = new Date()): { debut: Date; fin: Date; libelle: string; jour: string } {
  const jour = aujourdhuiQuebec(maintenant);
  if (periode === "semaine") {
    const lundi = lundiDe(jour);
    return { debut: debutJourQuebec(lundi), fin: debutJourQuebec(decalerJour(lundi, 7)), libelle: "Cette semaine", jour };
  }
  if (periode === "mois") {
    const premier = `${jour.slice(0, 8)}01`;
    const [a, m] = jour.split("-").map(Number);
    const suivant = m === 12 ? `${a + 1}-01-01` : `${a}-${String(m + 1).padStart(2, "0")}-01`;
    return { debut: debutJourQuebec(premier), fin: debutJourQuebec(suivant), libelle: "Ce mois", jour };
  }
  return { debut: debutJourQuebec(jour), fin: debutJourQuebec(decalerJour(jour, 1)), libelle: "Aujourd'hui", jour };
}

/** Heure de Québec « 8 h 30 » d'un instant. */
export function heureQuebec(d: Date): string {
  return d.toLocaleTimeString("fr-CA", { hour: "2-digit", minute: "2-digit", timeZone: "America/Toronto" }).replace(":", " h ").replace(/^0/, "");
}

/** Jour court de Québec « lun. 3 févr. » d'un instant. */
export function jourCourtQuebec(d: Date): string {
  return d.toLocaleDateString("fr-CA", { weekday: "short", day: "numeric", month: "short", timeZone: "America/Toronto" });
}

/** Coupe un texte à n caractères (« … » ajouté), espaces superflus retirés. */
export function tronquer(s: string | null | undefined, n = 40): string {
  const t = (s ?? "").replace(/\s+/g, " ").trim();
  return t.length <= n ? t : `${t.slice(0, Math.max(1, n - 1)).trimEnd()}…`;
}

/**
 * Désignation discrète d'un client dans un widget : prénom + ville au plus (jamais le nom de famille, le téléphone ni le
 * courriel). « Marie · Lévis », « Marie », « Lévis » ou « Client ».
 */
export function prenomVille(nom: string | null | undefined, ville?: string | null): string {
  const prenom = (nom ?? "").trim().split(/\s+/)[0] ?? "";
  const v = (ville ?? "").trim();
  return [prenom, v].filter(Boolean).join(" · ") || "Client";
}

/** Minuscules sans accents (recherche de la galerie). */
export function sansAccents(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** Pourcentage arrondi (0 si le total est nul). */
export function pourcent(part: number, total: number): number {
  return total > 0 ? Math.round((part / total) * 100) : 0;
}

/** Libellés des catégories (galerie). */
export const LIBELLES_CATEGORIES: Record<CategorieWidget, string> = {
  terrain: "Terrain",
  ventes: "Ventes",
  projets: "Projets",
  argent: "Argent",
  marketing: "Marketing",
  messages: "Messages",
  equipe: "Équipe",
  systeme: "Système",
  perso: "Perso",
};
