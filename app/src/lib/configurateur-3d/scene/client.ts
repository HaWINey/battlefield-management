/**
 * Ce que voit le client : zones visibles, finis offerts, scène épurée pour l'API publique (aucun prix,
 * aucun lien produit, aucune note interne). Module PUR.
 */

import { FAMILLE_DU_ROLE, type FiniCatalogueEntree } from "../materials/catalogue";
import { choixParDefaut, completerChoix, LIBELLES_ROLES, ROLES_FINIS, tousLesMurs, type Choix, type ConfigScene, type RoleFini, type Zone } from "./schema";
import { detailsCeramique, texteHauteurDosseret } from "../materials/ceramique";
import { CLES_CERAMIQUE, CLES_STYLES, estStyleGadget, groupeStyle, STYLES, type CleStyle, type SurfaceCeramique } from "./styles";
import { gadgetApplicable } from "./gadgets";
import { CLES_SDB, estSalleDeBain, stylesSdbPertinents, tousLesModules } from "./salle-de-bain";
import { FINIS_CARREAU_DOUCHE } from "./salle-de-bain-liste";
import { construireBoites, modulesActifs } from "../build";
import { disponibilite, eclairageArmoires, texteEclairageArmoires } from "./eclairage-armoires";
import { texteMobilier } from "./mobilier";
import { armoiresAmenageables, corrigerChoix, libelleArmoire, raisonAmenagement } from "./regles";
import { AMENAGEMENTS, amenagementsOfferts, DEF_AMENAGEMENT, estCleAmenagement, normaliserAmenagements, texteAmenagements, TITRES_EMPLACEMENTS, type CleAmenagement, type EmplacementAmenagement } from "./amenagements";
import { equipementsClient as equipementsDeScene, texteEquipements, type EquipementsClient } from "./equipements";
import { niveauDe } from "./coins";
import { armoiresParZone, PORTES_AU_PLURIEL, roleCouleurZone, styleArmoiresDe, zonesArmoiresPresentes, ZONES_ARMOIRES, type ZoneArmoires } from "./armoires";

/** Zones offertes au client, dans l'ordre (au moins deux variantes). */
export function zonesClient(scene: ConfigScene): Zone[] {
  return scene.zones
    .filter((z) => z.visibleClient && (z.variantes?.length ?? 0) > 1)
    .sort((a, b) => (a.ordre ?? 99) - (b.ordre ?? 99));
}

export interface RoleClient {
  role: RoleFini;
  titre: string;
  finis: FiniCatalogueEntree[];
}

/** Finis offerts pour un rôle : la liste `offerts` de la scène, sinon toute la famille du catalogue. */
export function finisOfferts(scene: ConfigScene, catalogue: FiniCatalogueEntree[], role: RoleFini): FiniCatalogueEntree[] {
  const f = scene.finis[role];
  if (!f) return [];
  const famille = catalogue.filter((c) => c.famille === (f.catalogue ?? FAMILLE_DU_ROLE[role]));
  const liste = f.offerts ? f.offerts.map((k) => famille.find((c) => c.cle === k)).filter((c): c is FiniCatalogueEntree => !!c) : famille;
  return [...liste].sort((a, b) => (f.offerts ? 0 : (a.ordre ?? 0) - (b.ordre ?? 0)));
}

/** Rôles de finis offerts au client, dans l'ordre des rôles. */
export function rolesClient(scene: ConfigScene, catalogue: FiniCatalogueEntree[]): RoleClient[] {
  return ROLES_FINIS.filter((r) => scene.finis[r] && scene.finis[r]!.visibleClient !== false)
    .map((role) => ({ role, titre: scene.finis[role]!.titre ?? (role === "armoiresBas" && scene.finis.armoiresIlot ? "Armoires du bas" : LIBELLES_ROLES[role]), finis: finisOfferts(scene, catalogue, role) }))
    .filter((r) => r.finis.length > 0);
}

/**
 * Scène pour la page publique : les zones cachées ne gardent que leur variante par défaut (elles restent
 * dessinées), les zones visibles toutes leurs variantes. Les vues internes sont retirées ; la vue de départ passe en premier.
 */
export function sceneClient(scene: ConfigScene): ConfigScene {
  const visibles = new Set(zonesClient(scene).map((z) => z.id));
  const def = choixParDefaut(scene);
  return {
    ...scene,
    zones: scene.zones.map((z) => (visibles.has(z.id) ? z : { ...z, variantes: (z.variantes ?? []).filter((v) => v.id === def.variantes[z.id]) })),
    // la vue de départ réglée (client.vueDepart) en premier : le moteur ouvre et recentre sur la première vue
    vues: [...scene.vues.filter((v) => v.visibleClient !== false)].sort((a, b) => Number(b.id === scene.client.vueDepart) - Number(a.id === scene.client.vueDepart)).slice(0, 4),
  };
}

/** Catalogue réduit aux finis offerts (page publique). */
export function catalogueClient(scene: ConfigScene, catalogue: FiniCatalogueEntree[]): FiniCatalogueEntree[] {
  const cles = new Set<string>();
  const out: FiniCatalogueEntree[] = [];
  for (const role of ROLES_FINIS) {
    if (!scene.finis[role]) continue;
    const liste = scene.finis[role]!.visibleClient === false
      ? finisOfferts(scene, catalogue, role).filter((f) => f.cle === scene.finis[role]!.defaut)
      : finisOfferts(scene, catalogue, role);
    for (const f of liste) {
      const k = `${f.famille}/${f.cle}`;
      if (cles.has(k)) continue;
      cles.add(k);
      out.push({ famille: f.famille, cle: f.cle, nom: f.nom, couleurHex: f.couleurHex, texture: f.texture, rugosite: f.rugosite ?? null, metal: f.metal ?? null, ordre: f.ordre, imageUrl: f.imageUrl ?? null });
    }
  }
  return out;
}

/**
 * Choix envoyés par le client, vérifiés : seulement des zones visibles et des finis offerts.
 * Renvoie null si quelque chose ne correspond pas (requête trafiquée).
 */
export function verifierChoixClient(scene: ConfigScene, catalogue: FiniCatalogueEntree[], recu: unknown): Choix | null {
  if (!recu || typeof recu !== "object") return null;
  const r = recu as { variantes?: unknown; finis?: unknown };
  const variantes: Record<string, string> = {};
  const finis: Partial<Record<RoleFini, string>> = {};
  const zones = new Map(zonesClient(scene).map((z) => [z.id, z]));
  for (const [zid, vid] of Object.entries((r.variantes ?? {}) as Record<string, unknown>)) {
    const z = zones.get(zid);
    if (!z || typeof vid !== "string" || !z.variantes?.some((v) => v.id === vid)) return null;
    variantes[zid] = vid;
  }
  const roles = new Map(rolesClient(scene, catalogue).map((x) => [x.role, x]));
  for (const [role, cle] of Object.entries((r.finis ?? {}) as Record<string, unknown>)) {
    const x = roles.get(role as RoleFini);
    // un rôle non offert au client peut revenir avec sa valeur par défaut (la page envoie tous ses choix)
    if (!x && typeof cle === "string" && scene.finis[role as RoleFini]?.defaut === cle) continue;
    if (!x || typeof cle !== "string" || !x.finis.some((f) => f.cle === cle)) return null;
    finis[role as RoleFini] = cle;
  }
  const murs: Record<string, string> = {};
  const modifiables = new Map(mursClient(scene, catalogue).map((m) => [m.id, m]));
  for (const [id, cle] of Object.entries(((r as { murs?: unknown }).murs ?? {}) as Record<string, unknown>)) {
    const m = modifiables.get(id);
    if (!m || typeof cle !== "string" || !m.finis.some((f) => f.cle === cle)) return null;
    murs[id] = cle;
  }
  const styles: Record<string, string> = {};
  const offerts = new Map(stylesClient(scene).map((x) => [x.cle, x]));
  for (const [k, v] of Object.entries(((r as { styles?: unknown }).styles ?? {}) as Record<string, unknown>)) {
    const st = offerts.get(k as CleStyle);
    // un style non offert peut revenir avec sa valeur par défaut
    if (!st && typeof v === "string" && scene.styles?.[k as CleStyle]?.defaut === v) continue;
    if (!st || typeof v !== "string" || !st.valeurs.some((x) => x.cle === v)) return null;
    styles[k] = v;
  }
  // aménagements intérieurs par armoire : offerts au client, armoire de la scène (ou valeurs du plan renvoyées telles quelles)
  const amenagements: Record<string, CleAmenagement[]> = {};
  const recusAm = ((r as { amenagements?: unknown }).amenagements ?? {}) as Record<string, unknown>;
  if (Object.keys(recusAm).length) {
    const offerts = scene.amenagements?.visibleClient === false ? [] : amenagementsOfferts(scene) ?? [];
    const armoires = new Map(armoiresAmenageables(scene, { variantes }).map((a) => [a.module, a]));
    for (const [id, liste] of Object.entries(recusAm)) {
      const a = armoires.get(id);
      if (!a || !Array.isArray(liste) || liste.length > 4) return null;
      if (!liste.every((k) => estCleAmenagement(k) && (offerts.includes(k) || a.plan.includes(k)))) return null;
      amenagements[id] = normaliserAmenagements(liste);
    }
  }
  // règles (scene/regles.ts) : une valeur devenue impossible revient à une valeur permise
  return corrigerChoix(scene, { variantes, finis, murs, styles, ...(Object.keys(amenagements).length ? { amenagements } : {}) }).choix;
}

export interface StyleClient { cle: CleStyle; titre: string; valeurs: readonly { cle: string; nom: string }[]; defaut: string }

/** Styles offerts au client (finition de peinture, forme des poignées). */
export function stylesClient(scene: ConfigScene): StyleClient[] {
  // type d'armoire de coin : seulement si le plan a une armoire de coin de ce niveau
  const coins = new Set([...scene.elementsFixes, ...scene.zones.flatMap((z) => [...(z.base ?? []), ...(z.variantes ?? []).flatMap((v) => v.modules)])]
    .flatMap((m) => (m.type === "armoireCoin" ? [niveauDe(m) === "bas" ? "typeCoinBas" : "typeCoinHaut"] : [])));
  // salle de bain : seulement les options qui ont un objet dans le plan (une douche, une vanité-meuble…)
  const sdb = stylesSdbPertinents(tousLesModules(scene));
  // gadgets : seulement ceux qui ont du sens dans ce plan (cuisson au mur, îlot, évier… ; scene/gadgets.ts)
  return CLES_STYLES.filter((k) => scene.styles?.[k] && scene.styles[k]!.visibleClient !== false && (k !== "typeCoinBas" && k !== "typeCoinHaut" || coins.has(k)) && (!CLES_SDB.includes(k) || sdb.has(k)) && (!estStyleGadget(k) || gadgetApplicable(scene, k)))
    .map((k) => {
      // valeurs offertes (réglages de l'entreprise) : sous-ensemble du registre, le défaut toujours compris
      const off = scene.styles![k]!.offertes;
      const valeurs = off?.length ? STYLES[k].valeurs.filter((x) => off.includes(x.cle) || x.cle === scene.styles![k]!.defaut) : STYLES[k].valeurs;
      return { cle: k, titre: STYLES[k].titre, valeurs, defaut: scene.styles![k]!.defaut };
    });
}

export interface ArmoiresZoneClient {
  zone: ZoneArmoires;
  /** « Haut », « Bas », « Îlot ». */
  titre: string;
  /** Couleur offerte pour cette zone (null : non offerte au client, ou l'îlot suit le bas). */
  couleur: RoleClient | null;
  /** Rôle qui donne la couleur (l'îlot suit armoiresBas sans fini à lui). */
  roleCouleur: RoleFini;
  /** Style de portes offert pour cette zone (null : non offert). */
  style: StyleClient | null;
}

/**
 * Armoires groupées par zone (page client « Armoires » : Haut / Bas / Îlot), seulement si la scène règle ses armoires
 * zone par zone (fini « armoiresIlot » ou style de portes par zone) et seulement les zones présentes dans la scène.
 * Liste vide : affichage d'avant (rôles et styles séparés).
 */
export function armoiresClient(scene: ConfigScene, catalogue: FiniCatalogueEntree[], choix?: Partial<Choix> | null): ArmoiresZoneClient[] {
  if (!armoiresParZone(scene)) return [];
  const roles = new Map(rolesClient(scene, catalogue).map((r) => [r.role, r]));
  const styles = new Map(stylesClient(scene).map((x) => [x.cle, x]));
  return zonesArmoiresPresentes(scene, choix).map((zone) => {
    const def = ZONES_ARMOIRES.find((x) => x.zone === zone)!;
    const roleCouleur = roleCouleurZone(scene, zone);
    // l'îlot qui suit le bas n'offre pas la couleur deux fois
    const couleur = zone === "ilot" && roleCouleur !== "armoiresIlot" ? null : roles.get(roleCouleur) ?? null;
    return { zone, titre: def.titre, couleur, roleCouleur, style: styles.get(def.style) ?? null };
  }).filter((z) => z.couleur || z.style);
}

/** Rôles et styles montrés dans le groupe « Armoires » (à ne pas répéter ailleurs). */
export function clesArmoiresGroupees(groupe: ArmoiresZoneClient[]): { roles: Set<RoleFini>; styles: Set<CleStyle> } {
  const roles = new Set<RoleFini>(), styles = new Set<CleStyle>();
  for (const z of groupe) { if (z.couleur) roles.add(z.couleur.role); if (z.style) styles.add(z.style.cle); }
  // chaque zone a son style : le style commun ne sert plus à rien pour le client
  if (groupe.length && groupe.every((z) => z.style)) styles.add("styleArmoires");
  return { roles, styles };
}

/**
 * Armoires zone par zone, en texte : « Îlot : Vert forêt, portes traditionnelles (panneau surélevé) ». Seulement si la
 * scène règle ses armoires par zone ; vide sinon.
 */
export function texteArmoires(scene: ConfigScene, catalogue: FiniCatalogueEntree[], choix: Choix): { zone: ZoneArmoires; titre: string; texte: string }[] {
  if (!armoiresParZone(scene)) return [];
  return zonesArmoiresPresentes(scene, choix).map((zone) => {
    const def = ZONES_ARMOIRES.find((x) => x.zone === zone)!;
    const role = roleCouleurZone(scene, zone), f = scene.finis[role];
    const nom = f ? catalogue.find((c) => c.famille === (f.catalogue ?? FAMILLE_DU_ROLE[role]) && c.cle === choix.finis[role])?.nom ?? choix.finis[role] : undefined;
    const st = styleArmoiresDe(choix, zone);
    return { zone, titre: def.titre, texte: [nom, PORTES_AU_PLURIEL[st] ?? `portes ${st}`].filter(Boolean).join(", ") };
  });
}

/** Texte lisible des choix (courriel interne, activité, résumé pour Claude). */
export function texteChoix(scene: ConfigScene, catalogue: FiniCatalogueEntree[], choix: Choix): string[] {
  const L: string[] = [];
  for (const z of zonesClient(scene)) {
    const v = z.variantes?.find((x) => x.id === choix.variantes[z.id]);
    if (v) L.push(`${z.titre} : ${v.titre}`);
  }
  const plies = new Set<CleStyle>();
  // armoires réglées par zone : une ligne par zone (couleur et portes), à la place des rôles et styles d'armoires
  const parZone = texteArmoires(scene, catalogue, choix);
  for (const z of parZone) L.push(`Armoires, ${z.titre.toLowerCase()} : ${z.texte}`);
  const sautRoles = new Set<RoleFini>(parZone.length ? ["armoiresHaut", "armoiresBas", "armoiresIlot"] : []);
  const sautStyles = new Set<CleStyle>(parZone.length ? ["styleArmoires", "styleArmoiresHaut", "styleArmoiresBas", "styleArmoiresIlot"] : []);
  for (const r of rolesClient(scene, catalogue)) {
    if (sautRoles.has(r.role)) continue;
    const f = r.finis.find((x) => x.cle === choix.finis[r.role]);
    // céramique : format, pose, joint et hauteur ajoutés au fini (« Zellige blanc cassé 3x12, pose verticale… »)
    const surface = r.role in CLES_CERAMIQUE ? (r.role as SurfaceCeramique) : null;
    const details = surface ? detailsSurface(scene, catalogue, choix, surface) : null;
    if (details) for (const k of details.cles) plies.add(k);
    L.push(`${r.titre} : ${f?.nom ?? choix.finis[r.role] ?? "—"}${details?.texte.length ? `, ${details.texte.join(", ")}` : ""}`);
  }
  for (const m of mursClient(scene, catalogue)) {
    const cle = choix.murs?.[m.id];
    if (!cle) continue;
    L.push(`Couleur, ${m.nom} : ${m.finis.find((x) => x.cle === cle)?.nom ?? cle}`);
  }
  // luminaires, tabourets et chaises : une ligne par élément (« Luminaires : 3 suspensions, cloche en métal, fini laiton »)
  const mobilier = texteMobilier(scene, choix, modulesActifs(scene, choix).map((a) => a.module));
  for (const l of mobilier.lignes) L.push(l.texte);
  for (const k of mobilier.cles) plies.add(k);
  // éclairage des armoires : une ligne (« Éclairage des armoires : ruban DEL sous les armoires du haut, 3000 K blanc doux »)
  const ea = texteEclairageArmoires(eclairageArmoires(scene, choix), scene);
  if (ea) L.push(ea);
  for (const k of ["lumiereSousHauts", "temperatureDel", "lumiereCorniche", "lumierePlinthe", "lumiereInterieur", "interrupteurDel"] as const) plies.add(k);
  // évier, robinet, électros : une ligne chacun (« Évier : à tablier (façade apparente), granit noir »)
  const equip = texteEquipements(scene, choix, modulesActifs(scene, choix).map((a) => a.module));
  for (const l of equip.lignes) L.push(l.texte);
  for (const k of equip.cles) plies.add(k);
  for (const st of stylesClient(scene)) {
    if (plies.has(st.cle) || sautStyles.has(st.cle)) continue;
    const v = choix.styles?.[st.cle] ?? st.defaut;
    L.push(`${st.titre} : ${st.valeurs.find((x) => x.cle === v)?.nom ?? v}`);
  }
  // aménagements intérieurs (plan ou choix) : une ligne par armoire aménagée, sans identifiant
  for (const a of texteAmenagementsArmoires(scene, choix)) L.push(`Aménagement, ${a.armoire} : ${a.texte}`);
  return L;
}

/** Armoires aménagées (plan ou choix) en texte : { armoire: « armoire du bas de 15 po », texte, cles }. */
export function texteAmenagementsArmoires(scene: ConfigScene, choix: Partial<Choix> | null): { module: string; armoire: string; texte: string; cles: CleAmenagement[] }[] {
  const presents = Object.values(choix?.amenagements ?? {}).some((l) => l.length)
    || [...scene.elementsFixes, ...scene.zones.flatMap((z) => [...(z.base ?? []), ...(z.variantes ?? []).flatMap((v) => v.modules)])].some((m) => ((m as { amenagements?: unknown[] }).amenagements?.length ?? 0) > 0);
  if (!presents) return [];
  return armoiresAmenageables(scene, choix).filter((a) => a.actuels.length).map((a) => ({ module: a.module, armoire: libelleArmoire(a), texte: texteAmenagements(a.actuels).toLowerCase(), cles: a.actuels }));
}

export interface OptionAmenagement { cle: CleAmenagement; nom: string; possible: boolean; raison: string | null; choisi: boolean }
export interface ArmoireAmenagements {
  module: string;
  /** « Armoire du bas de 15 po ». */
  titre: string;
  groupes: { emplacement: EmplacementAmenagement; titre: string; options: OptionAmenagement[] }[];
  actuels: CleAmenagement[];
  /** Au moins un aménagement possible dans cette armoire. */
  possible: boolean;
}

/**
 * Aménagements proposés pour UNE armoire (carte « Aménagement » de la page client, éditeur) : offerts par la scène
 * (équipe : tous), groupés par emplacement, possibles ou non (raison sans identifiant). null : pas une armoire
 * aménageable, ou rien d'offert au client.
 */
export function optionsAmenagement(scene: ConfigScene, choix: Partial<Choix> | null, module: string, opts: { equipe?: boolean } = {}): ArmoireAmenagements | null {
  const offerts = opts.equipe ? AMENAGEMENTS.map((a) => a.cle) : scene.amenagements?.visibleClient === false ? null : amenagementsOfferts(scene);
  if (!offerts?.length) return null;
  const a = armoiresAmenageables(scene, choix).find((x) => x.module === module);
  if (!a) return null;
  const groupes = (["corps", "tiroir", "lumiere"] as EmplacementAmenagement[]).map((emplacement) => ({
    emplacement,
    titre: TITRES_EMPLACEMENTS[emplacement],
    options: offerts.filter((k) => DEF_AMENAGEMENT[k].emplacement === emplacement).map((k) => {
      const raison = raisonAmenagement(a, k);
      return { cle: k, nom: opts.equipe ? DEF_AMENAGEMENT[k].nom : DEF_AMENAGEMENT[k].court, possible: !raison, raison, choisi: a.actuels.includes(k) };
    }),
  })).filter((g) => g.options.length);
  const titre = libelleArmoire(a);
  return { module, titre: titre.charAt(0).toUpperCase() + titre.slice(1), groupes, actuels: a.actuels, possible: groupes.some((g) => g.options.some((o) => o.possible)) };
}

/** Texture du fini choisi pour un rôle (catalogue de la scène). */
export function textureDuRole(scene: ConfigScene, catalogue: FiniCatalogueEntree[], choix: Choix, role: RoleFini): string | null {
  const f = scene.finis[role];
  if (!f) return null;
  const cle = choix.finis[role] ?? f.defaut;
  return catalogue.find((c) => c.famille === (f.catalogue ?? FAMILLE_DU_ROLE[role]) && c.cle === cle)?.texture ?? null;
}

/**
 * Céramique d'une surface (dosseret, plancher) : détails lisibles des styles offerts (format, pose effective, joint,
 * hauteur du dosseret) et clés de styles qu'ils résument. Rien pour les styles non offerts.
 */
export function detailsSurface(scene: ConfigScene, catalogue: FiniCatalogueEntree[], choix: Choix, surface: SurfaceCeramique): { texte: string[]; cles: CleStyle[] } {
  const k = CLES_CERAMIQUE[surface];
  const offert = (c: CleStyle) => !!scene.styles?.[c];
  const val = (c: CleStyle) => (offert(c) ? choix.styles?.[c] ?? scene.styles![c]!.defaut : undefined);
  const texte = detailsCeramique(textureDuRole(scene, catalogue, choix, surface), { format: val(k.format), pose: val(k.pose), joint: val(k.joint), largeurJoint: val(k.largeurJoint), fini: "fini" in k ? val(k.fini) : undefined });
  if (surface === "dosseret") { const h = texteHauteurDosseret(val("hauteurDosseret")); if (h) texte.push(h); }
  if (surface === "ceramiqueDouche") { const f = FINIS_CARREAU_DOUCHE.find((x) => x.cle === val("finiCeramiqueDouche")); if (f) texte.push(`fini ${f.nom.toLowerCase()}`); }
  const cles = CLES_STYLES.filter((c) => offert(c) && groupeStyle(c)?.surface === surface);
  return { texte, cles };
}

export interface MurClient {
  id: string;
  nom: string;
  /** Couleur de départ (celle du mur, sinon de l'accent ou des murs). */
  defaut: string | undefined;
  finis: FiniCatalogueEntree[];
}

/** Murs dont le client choisit la couleur (marqués « couleurModifiable »), avec les peintures offertes. */
export function mursClient(scene: ConfigScene, catalogue: FiniCatalogueEntree[]): MurClient[] {
  const peintures = scene.finis.murs ? finisOfferts(scene, catalogue, "murs") : catalogue.filter((c) => c.famille === "peinture");
  return tousLesMurs(scene).filter((m) => m.couleurModifiable).map((m, i) => ({
    id: m.id,
    nom: m.nom ?? `Mur ${i + 1}`,
    defaut: m.couleur ?? (m.accent ? scene.finis.mursAccent?.defaut : undefined) ?? scene.finis.murs?.defaut,
    finis: peintures,
  }));
}

export interface MobilierClient {
  surface: "luminaires" | "tabourets" | "chaises" | "armoires";
  titre: string;
  styles: StyleClient[];
  /** Petite note sous le titre (éclairage des armoires : « se voit le soir »). */
  note?: string;
}

/**
 * Section « L'éclairage et les assises » de la page client : styles offerts par élément, seulement pour ce qui est
 * dans la scène (suspensions, tabourets, table avec chaises ; les encastrés valent toujours). Le fini est caché pour un
 * modèle d'origine (globe, tabouret ou chaise d'origine) et le nombre pour un luminaire linéaire.
 */
export function mobilierClient(scene: ConfigScene, choix: Partial<Choix> | null): MobilierClient[] {
  // salle de bain (C7) : pas de section « Éclairage et assises » (le luminaire de la vanité est dans la section Vanité)
  if (estSalleDeBain(scene)) return [];
  const c = completerChoix(scene, choix);
  const mods = modulesActifs(scene, c).map((a) => a.module);
  const a = { luminaires: mods.some((m) => m.type === "luminaires"), tabourets: mods.some((m) => m.type === "tabourets"), chaises: mods.some((m) => m.type === "table" && (m.chaises ?? 6) > 0) };
  const v = (k: CleStyle) => c.styles?.[k] ?? STYLES[k].defaut;
  const cache = (k: CleStyle): boolean =>
    (k === "finiLuminaires" && v("styleLuminaires") === "globe") || (k === "nombreLuminaires" && v("styleLuminaires") === "lineaire")
    || (k === "finiTabourets" && v("styleTabourets") === "classique") || (k === "finiChaises" && v("styleChaises") === "classique")
    || (!a.luminaires && k !== "encastres" && groupeStyle(k)?.surface === "luminaires");
  const tous = stylesClient(scene).filter((st) => groupeStyle(st.cle)?.groupe === "mobilier" && !cache(st.cle));
  const titres = { luminaires: "Luminaires", tabourets: "Tabourets", chaises: "Chaises de la table", armoires: "Éclairage des armoires" } as const;
  const groupes: MobilierClient[] = (["luminaires", "tabourets", "chaises"] as const)
    .filter((sf) => sf === "luminaires" || a[sf])
    .map((sf) => ({ surface: sf, titre: titres[sf], styles: tous.filter((st) => groupeStyle(st.cle)?.surface === sf) }))
    .filter((x) => x.styles.length > 0);
  // éclairage sous et dans les armoires (scene/eclairage-armoires.ts) : seulement ce que le plan permet
  const stArmoires = tous.filter((st) => groupeStyle(st.cle)?.surface === "armoires");
  if (stArmoires.length) {
    let boites: ReturnType<typeof construireBoites> = [];
    try { boites = construireBoites(scene, c); } catch { /* scène invalide : rien */ }
    const d = disponibilite(boites, scene.plafond);
    const e = eclairageArmoires(scene, c);
    const allume = e.sousHauts !== "aucun" && d.sousHauts || e.corniche || e.plinthe || e.interieur;
    const garder = (k: CleStyle) => (k === "lumiereSousHauts" ? d.sousHauts : k === "lumiereCorniche" ? d.corniche || e.corniche : k === "lumierePlinthe" ? d.plinthe || e.plinthe
      : k === "temperatureDel" || k === "interrupteurDel" ? allume : true);
    const styles = boites.some((b) => b.k === "haut" || b.k === "caisson" || b.k === "colonne") ? stArmoires.filter((st) => garder(st.cle)) : [];
    if (styles.length) groupes.push({ surface: "armoires", titre: titres.armoires, styles, note: "La lumière se voit le soir (bouton Soir)." });
  }
  return groupes;
}

export interface EquipementClient { surface: EquipementsClient["surface"]; titre: string; styles: StyleClient[] }

/**
 * Sections « Évier et robinet » et « Électroménagers » de la page client : styles offerts par élément, seulement si le
 * plan a un évier (ou des électros). La pose de l'évier est cachée pour un évier à tablier.
 */
export function equipementsClient(scene: ConfigScene, choix: Partial<Choix> | null): EquipementClient[] {
  const c = completerChoix(scene, choix);
  const offerts = stylesClient(scene);
  const parCle = new Map(offerts.map((x) => [x.cle, x]));
  return equipementsDeScene(scene, c, modulesActifs(scene, c).map((a) => a.module), offerts.map((x) => x.cle))
    .map((g) => ({ surface: g.surface, titre: g.titre, styles: g.styles.map((k) => parCle.get(k)!).filter(Boolean) }));
}
