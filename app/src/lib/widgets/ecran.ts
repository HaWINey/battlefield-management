/**
 * Widgets (vague 18) — réponse de la route publique /api/widgets/ecran/<jeton> : JSON compact lu par Scriptable (iPhone)
 * et KWGT (Android). `resume` = une ligne de texte toute prête, pour les applications qui ne savent afficher qu'un texte.
 */
import type { DonneesWidget } from "./types";
import type { WidgetEcran } from "./charger-jeton";
import { urlApp } from "@/lib/config/url-app";

export interface ReponseEcran {
  genereLe: string;
  widgets: (WidgetEcran & { resume: string })[];
}

/** Une ligne lisible pour un widget (au plus ~80 caractères). */
export function resumeDonnees(d: DonneesWidget): string {
  const court = (s: string) => (s.length > 80 ? `${s.slice(0, 79)}…` : s);
  switch (d.genre) {
    case "chiffre":
      return court(`${d.valeur} ${d.libelle}`.trim());
    case "liste":
      if (!d.lignes.length) return "Rien pour l'instant";
      return court(d.lignes.slice(0, 3).map((l) => (l.valeur ? `${l.titre} (${l.valeur})` : l.titre)).join(" · ") + (d.plus ? ` +${d.plus}` : ""));
    case "progression":
      return court(`${d.libelle} : ${d.texte ?? `${d.valeur} / ${d.cible}`}`);
    case "serie":
      return court(d.total ? `${d.libelle} : ${d.total}` : `${d.libelle} : ${d.points[d.points.length - 1]?.valeur ?? 0}`);
    case "repartition":
      return court(`${d.libelle} : ${d.parts.slice(0, 3).map((p) => `${p.etiquette} ${p.valeur}`).join(", ")}`);
    case "actions":
      return court(d.boutons.map((b) => b.libelle).join(" · "));
    case "texte":
      return court(d.texte);
    case "vide":
      return court(d.message);
  }
}

/** Lien interne d'un widget (chemin du CRM commençant par « / », jamais « // »), ou null. */
export function lienDe(d: DonneesWidget): string | null {
  const l = "lien" in d ? d.lien : d.genre === "actions" ? d.boutons[0]?.lien : undefined;
  return typeof l === "string" && l.startsWith("/") && !l.startsWith("//") ? l : null;
}

/** Adresse publique du CRM (même source que le flux iCal et le connecteur MCP). */
export function origineCrm(): string {
  return urlApp();
}

/** URL du lien de widgets d'un jeton. */
export const urlEcran = (jeton: string, origine: string = origineCrm()): string => `${origine}/api/widgets/ecran/${jeton}`;

export function construireEcran(widgets: WidgetEcran[], maintenant: Date): ReponseEcran {
  return { genereLe: maintenant.toISOString(), widgets: widgets.map((w) => ({ ...w, resume: resumeDonnees(w.donnees) })) };
}
