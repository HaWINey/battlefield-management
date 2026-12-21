/**
 * Suivi anonyme de la page client : ce que le client a regardé et essayé (vues, options, finis, couleurs de murs,
 * styles, plan, ambiance) et combien de temps. Aucune donnée personnelle. Module PUR.
 */

import type { FiniCatalogueEntree } from "./materials/catalogue";
import { mursClient, rolesClient, stylesClient, zonesClient } from "./scene/client";
import type { ConfigScene } from "./scene/schema";

export interface Suivi { secondes?: number; essais?: Record<string, number>; sessions?: number }

const MAX_CLES = 300, MAX_PAR_ENVOI = 60, MAX_VALEUR = 100_000;
const CLE_VALIDE = /^(zone|fini|mur|style):[A-Za-z0-9_-]{1,60}:[A-Za-z0-9_-]{1,60}$|^(vue):[A-Za-z0-9_-]{1,40}$|^(plan|soir|favori|comparer|visite|image|note|armoires|amenagement)$/;

/** Ajoute un envoi de la page (incréments) au suivi gardé ; tout ce qui est inattendu est ignoré. */
export function fusionnerSuivi(actuel: unknown, recu: unknown): Suivi {
  const a = (actuel && typeof actuel === "object" ? actuel : {}) as Suivi;
  const r = (recu && typeof recu === "object" ? recu : {}) as { secondes?: unknown; essais?: unknown; nouvelleSession?: unknown };
  const essais: Record<string, number> = { ...(a.essais ?? {}) };
  let n = 0;
  for (const [k, v] of Object.entries((r.essais && typeof r.essais === "object" ? r.essais : {}) as Record<string, unknown>)) {
    if (n++ >= MAX_PAR_ENVOI) break;
    if (!CLE_VALIDE.test(k) || typeof v !== "number" || !Number.isFinite(v) || v <= 0) continue;
    if (!(k in essais) && Object.keys(essais).length >= MAX_CLES) continue;
    essais[k] = Math.min(MAX_VALEUR, (essais[k] ?? 0) + Math.min(500, Math.round(v)));
  }
  const s = typeof r.secondes === "number" && Number.isFinite(r.secondes) ? Math.max(0, Math.min(1800, Math.round(r.secondes))) : 0;
  return {
    secondes: Math.min(10_000_000, (a.secondes ?? 0) + s),
    sessions: (a.sessions ?? 0) + (r.nouvelleSession === true ? 1 : 0),
    essais,
  };
}

export interface ResumeSuivi { minutes: number; sessions: number; lignes: string[] }

/** Résumé lisible : temps, puis par zone et par fini les choix les plus essayés. */
export function resumeSuivi(scene: ConfigScene, catalogue: FiniCatalogueEntree[], suivi: unknown): ResumeSuivi {
  const s = (suivi && typeof suivi === "object" ? suivi : {}) as Suivi;
  const e = s.essais ?? {};
  const top = (prefixe: string, nom: (cle: string) => string) =>
    Object.entries(e).filter(([k]) => k.startsWith(prefixe)).sort((x, y) => y[1] - x[1]).slice(0, 3).map(([k, n]) => `${nom(k.slice(prefixe.length))} (${n})`);
  const lignes: string[] = [];
  for (const z of zonesClient(scene)) {
    const t = top(`zone:${z.id}:`, (v) => z.variantes?.find((x) => x.id === v)?.titre ?? v);
    if (t.length) lignes.push(`${z.titre} : ${t.join(", ")}`);
  }
  for (const r of rolesClient(scene, catalogue)) {
    const t = top(`fini:${r.role}:`, (c) => r.finis.find((f) => f.cle === c)?.nom ?? c);
    if (t.length) lignes.push(`${r.titre} : ${t.join(", ")}`);
  }
  for (const m of mursClient(scene, catalogue)) {
    const t = top(`mur:${m.id}:`, (c) => m.finis.find((f) => f.cle === c)?.nom ?? c);
    if (t.length) lignes.push(`Couleur, ${m.nom} : ${t.join(", ")}`);
  }
  for (const st of stylesClient(scene)) {
    const t = top(`style:${st.cle}:`, (c) => st.valeurs.find((x) => x.cle === c)?.nom ?? c);
    if (t.length) lignes.push(`${st.titre} : ${t.join(", ")}`);
  }
  const vues = top("vue:", (v) => scene.vues.find((x) => x.id === v)?.titre ?? v);
  if (vues.length) lignes.push(`Vues regardées : ${vues.join(", ")}`);
  const autres = [["plan", "Plan 2D"], ["soir", "Ambiance du soir"], ["visite", "Visite à hauteur d'yeux"], ["armoires", "Armoires ouvertes"], ["favori", "Combinaisons gardées"], ["comparer", "Comparaisons"], ["image", "Images enregistrées"], ["note", "Notes posées dans la 3D"]]
    .filter(([k]) => e[k]).map(([k, l]) => `${l} (${e[k]})`);
  if (autres.length) lignes.push(`Aussi : ${autres.join(", ")}`);
  return { minutes: Math.round((s.secondes ?? 0) / 6) / 10, sessions: s.sessions ?? 0, lignes };
}
