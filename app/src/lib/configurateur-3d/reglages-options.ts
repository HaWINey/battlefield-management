/**
 * Réglages des OPTIONS du configurateur, par entreprise (Réglages → Configurateur 3D ; MCP configurateur.reglagesLire /
 * reglagesModifier / reglagesAppliquer). Module PUR.
 *
 * L'admin décide ce qui est offert d'office dans les NOUVEAUX configurateurs : quels styles (finition, poignées, portes,
 * céramique, coins…), quelles valeurs et lesquelles par défaut, quels finis par rôle, ce que le client voit, et les
 * règles « de goût » désactivées. Appliqué à la création depuis une fiche de mesures (coquille) ou un gabarit intégré,
 * JAMAIS aux configurateurs existants (sauf « appliquer à ce configurateur », explicite).
 *
 * Réglage absent (ou style non mentionné) = comportement d'avant : la scène garde ce que le gabarit / la coquille offre.
 * Stocké dans l'AppSetting `configurateur:options` (JSON) de l'organisation.
 */

import { ROLES_FINIS, type ConfigScene, type RoleFini } from "./scene/schema";
import { CLES_STYLES, STYLES, type CleStyle } from "./scene/styles";
import { erreursCeramique, REGLES_DESACTIVABLES } from "./scene/regles";
import { CLES_AMENAGEMENTS, DEF_AMENAGEMENT, type CleAmenagement } from "./scene/amenagements";

export const CLE_REGLAGE_OPTIONS = "configurateur:options";

export interface ReglageStyle {
  /** Offert d'office dans les nouveaux configurateurs. */
  offert: boolean;
  defaut?: string;
  /** Valeurs offertes au client (absent : toutes). */
  valeurs?: string[];
  /** Faux : réglé par l'équipe, caché au client. */
  visibleClient?: boolean;
}
export interface ReglageRole {
  /** Clés du catalogue offertes au client (absent : toute la famille). */
  offerts?: string[];
  defaut?: string;
  visibleClient?: boolean;
}
export interface ReglagesOptions {
  styles: Partial<Record<CleStyle, ReglageStyle>>;
  finis: Partial<Record<RoleFini, ReglageRole>>;
  reglesDesactivees: string[];
  /**
   * Aménagements intérieurs offerts d'office (F3) : absent = TOUS (L'admin décoche ce qu'il n'installe pas) ; offerts [] =
   * aucun ; visibleClient false = posés par l'équipe seulement.
   */
  amenagements?: { offerts: CleAmenagement[]; visibleClient?: boolean };
}

/** Styles offerts aujourd'hui par les gabarits intégrés et les coquilles (affichage de la page : état d'origine). */
export const STYLES_OFFERTS_ORIGINE: readonly CleStyle[] = [
  "finitionPeinture", "formePoignees", "styleArmoires", "poseDosseret", "posePlancher", "formatDosseret", "jointDosseret",
  "largeurJointDosseret", "hauteurDosseret", "formatPlancher", "jointPlancher", "largeurJointPlancher",
  // éclairage des armoires (lot 3), offert par les gabarits et les coquilles
  "lumiereSousHauts", "temperatureDel", "lumiereCorniche", "lumierePlinthe", "lumiereInterieur", "interrupteurDel",
  // moulures (scene/moulures-liste.ts : MOULURES_OFFERTES_DEFAUT)
  "couronne", "cacheLumiere", "plinthes", "cadrages", "corbeaux", "cantonniere", "panneauxFin", "pilastres", "couleurMoulures", "couleurPlinthes",
  "finiCarreauDosseret", "finiCarreauPlancher", "typeEvier", "poseEvier", "couleurEvier", "styleRobinet", "finiRobinet", "finiElectros",
  "frigoIntegre", "laveVaisselleIntegre",
];
/** Défauts d'origine des gabarits (finitionPeinture : velours). */
export const DEFAUTS_ORIGINE: Partial<Record<CleStyle, string>> = { finitionPeinture: "velours", lumiereSousHauts: "ruban" };

export const REGLAGES_VIDES: ReglagesOptions = { styles: {}, finis: {}, reglesDesactivees: [] };

const cles = (k: CleStyle) => STYLES[k].valeurs.map((v) => v.cle);
const listeTextes = (v: unknown, max = 60): string[] | undefined =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length < 80))].slice(0, max) : undefined;

/** Réglages lus (JSON brut ou objet) et nettoyés : clés inconnues ignorées, valeurs hors registre retirées. */
export function reglagesOptionsValides(brut: unknown): ReglagesOptions {
  let o: unknown = brut;
  if (typeof brut === "string") { try { o = JSON.parse(brut); } catch { o = null; } }
  const out: ReglagesOptions = { styles: {}, finis: {}, reglesDesactivees: [] };
  if (!o || typeof o !== "object") return out;
  const r = o as Record<string, unknown>;
  for (const [k, v] of Object.entries((r.styles ?? {}) as Record<string, unknown>)) {
    if (!(CLES_STYLES as string[]).includes(k) || !v || typeof v !== "object") continue;
    const st = v as Record<string, unknown>, ks = cles(k as CleStyle);
    const valeurs = listeTextes(st.valeurs)?.filter((x) => ks.includes(x));
    const defaut = typeof st.defaut === "string" && ks.includes(st.defaut) ? st.defaut : undefined;
    out.styles[k as CleStyle] = {
      offert: st.offert !== false,
      ...(defaut ? { defaut } : {}),
      ...(valeurs?.length ? { valeurs } : {}),
      ...(st.visibleClient === false ? { visibleClient: false } : {}),
    };
  }
  for (const [k, v] of Object.entries((r.finis ?? {}) as Record<string, unknown>)) {
    if (!(ROLES_FINIS as readonly string[]).includes(k) || !v || typeof v !== "object") continue;
    const f = v as Record<string, unknown>;
    const offerts = listeTextes(f.offerts);
    out.finis[k as RoleFini] = {
      ...(offerts?.length ? { offerts } : {}),
      ...(typeof f.defaut === "string" && f.defaut ? { defaut: f.defaut } : {}),
      ...(f.visibleClient === false ? { visibleClient: false } : {}),
    };
  }
  out.reglesDesactivees = (listeTextes(r.reglesDesactivees) ?? []).filter((x) => REGLES_DESACTIVABLES.includes(x));
  if (r.amenagements && typeof r.amenagements === "object") {
    const a = r.amenagements as Record<string, unknown>;
    const offerts = (listeTextes(a.offerts) ?? []).filter((x): x is CleAmenagement => (CLES_AMENAGEMENTS as readonly string[]).includes(x));
    out.amenagements = { offerts: CLES_AMENAGEMENTS.filter((k) => offerts.includes(k)), ...(a.visibleClient === false ? { visibleClient: false } : {}) };
  }
  return out;
}

/** Erreurs d'un réglage (enregistrement refusé) : défaut hors des valeurs, céramique impossible, fini inconnu. */
export function erreursReglages(r: ReglagesOptions, catalogue?: { famille: string; cle: string }[], familles?: Partial<Record<RoleFini, string>>): string[] {
  const out: string[] = [];
  const defauts: Partial<Record<CleStyle, { defaut: string }>> = {};
  for (const [k, st] of Object.entries(r.styles) as [CleStyle, ReglageStyle][]) {
    if (!st.offert) continue;
    const d = st.defaut ?? STYLES[k].defaut;
    if (st.valeurs?.length && !st.valeurs.includes(d)) out.push(`${STYLES[k].titre} : la valeur par défaut « ${d} » doit être parmi les valeurs offertes.`);
    defauts[k] = { defaut: d };
  }
  out.push(...erreursCeramique(defauts));
  if (catalogue) {
    for (const [role, f] of Object.entries(r.finis) as [RoleFini, ReglageRole][]) {
      const fam = familles?.[role];
      const dispo = new Set(catalogue.filter((c) => !fam || c.famille === fam).map((c) => c.cle));
      for (const c of [...(f.offerts ?? []), ...(f.defaut ? [f.defaut] : [])]) if (!dispo.has(c)) out.push(`Fini « ${role} » : « ${c} » n'existe pas dans le catalogue.`);
      if (f.defaut && f.offerts?.length && !f.offerts.includes(f.defaut)) out.push(`Fini « ${role} » : le fini par défaut doit être parmi les finis offerts.`);
    }
  }
  return out;
}

/**
 * Applique les réglages à une scène (copie) : styles offerts / retirés, valeurs, défauts et visibilité, finis des rôles
 * PRÉSENTS dans la scène, règles de goût désactivées. Rien n'est ajouté pour un réglage absent.
 */
export function appliquerReglagesOptions(scene: ConfigScene, r: ReglagesOptions, opts: { amenagements?: boolean } = {}): { scene: ConfigScene; changements: string[] } {
  const s: ConfigScene = JSON.parse(JSON.stringify(scene));
  const changements: string[] = [];
  const styles: Record<string, unknown> = { ...(s.styles ?? {}) };
  for (const [k, st] of Object.entries(r.styles) as [CleStyle, ReglageStyle][]) {
    if (!st.offert) {
      if (styles[k]) { delete styles[k]; changements.push(`${STYLES[k].titre} : retiré`); }
      continue;
    }
    const avant = (styles[k] as { defaut?: string } | undefined)?.defaut;
    const ks = cles(k);
    let defaut = st.defaut ?? avant ?? DEFAUTS_ORIGINE[k] ?? STYLES[k].defaut;
    if (st.valeurs?.length && !st.valeurs.includes(defaut)) defaut = st.valeurs[0];
    if (!ks.includes(defaut)) continue;
    styles[k] = { defaut, ...(st.visibleClient === false ? { visibleClient: false } : {}), ...(st.valeurs?.length ? { offertes: st.valeurs.includes(defaut) ? st.valeurs : [defaut, ...st.valeurs] } : {}) };
    changements.push(`${STYLES[k].titre} : offert (défaut ${defaut}${st.valeurs?.length ? `, ${st.valeurs.length} valeur(s)` : ""}${st.visibleClient === false ? ", caché au client" : ""})`);
  }
  // céramique : une combinaison impossible garde la pose d'origine
  for (const e of erreursCeramique(styles as never)) {
    for (const pose of ["poseDosseret", "posePlancher"] as const) if (styles[pose] && e.includes(pose === "poseDosseret" ? "dosseret" : "plancher")) styles[pose] = { ...(styles[pose] as object), defaut: "origine" };
  }
  if (Object.keys(styles).length) s.styles = styles as ConfigScene["styles"]; else delete s.styles;
  for (const [role, f] of Object.entries(r.finis) as [RoleFini, ReglageRole][]) {
    const fr = s.finis[role];
    if (!fr) continue;
    if (f.offerts?.length) fr.offerts = f.offerts;
    if (f.defaut) fr.defaut = f.defaut;
    if (fr.offerts?.length && !fr.offerts.includes(fr.defaut)) fr.defaut = fr.offerts[0];
    if (f.visibleClient === false) fr.visibleClient = false;
    changements.push(`Fini « ${role} » réglé`);
  }
  if (r.reglesDesactivees.length) { s.regles = { desactivees: r.reglesDesactivees }; changements.push(`Règles de goût désactivées : ${r.reglesDesactivees.join(", ")}`); }
  // aménagements intérieurs : à la création (ou « appliquer à ce configurateur »), offerts selon le réglage (absent = tous)
  if (opts.amenagements || r.amenagements) {
    const offerts = r.amenagements ? r.amenagements.offerts : [...CLES_AMENAGEMENTS];
    if (!offerts.length) { if (s.amenagements) { delete s.amenagements; changements.push("Aménagements intérieurs : retirés"); } }
    else {
      s.amenagements = { ...(offerts.length < CLES_AMENAGEMENTS.length ? { offerts } : {}), ...(r.amenagements?.visibleClient === false ? { visibleClient: false } : {}) };
      changements.push(`Aménagements intérieurs offerts : ${offerts.length === CLES_AMENAGEMENTS.length ? "tous" : offerts.map((k) => DEF_AMENAGEMENT[k].court.toLowerCase()).join(", ")}`);
    }
  }
  return { scene: s, changements };
}

/** Réglage complet d'un style pour l'affichage (réglage enregistré, sinon l'état d'origine des gabarits). */
export function reglageStyleAffiche(r: ReglagesOptions, k: CleStyle): Required<Pick<ReglageStyle, "offert" | "defaut">> & ReglageStyle {
  const st = r.styles[k];
  if (st) return { ...st, offert: st.offert, defaut: st.defaut ?? DEFAUTS_ORIGINE[k] ?? STYLES[k].defaut };
  return { offert: STYLES_OFFERTS_ORIGINE.includes(k), defaut: DEFAUTS_ORIGINE[k] ?? STYLES[k].defaut };
}
