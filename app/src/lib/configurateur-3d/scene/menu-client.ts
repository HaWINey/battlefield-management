/**
 * Menu de la page client en sections déroulantes (accordéon) et apparence de départ de la page : quelles sections ont
 * du contenu, dans quel ordre, lesquelles sont ouvertes au départ ou masquées (client.sections), résumé du choix
 * courant à droite de chaque en-tête, vue et ambiance de départ. Module PUR (page client, éditeur, MCP).
 */

import type { FiniCatalogueEntree } from "../materials/catalogue";
import { MOTIF_PAR_TEXTURE } from "../materials/poses-liste";
import { armoiresClient, clesArmoiresGroupees, type ArmoiresZoneClient, detailsSurface, equipementsClient, mobilierClient, mursClient, rolesClient, stylesClient, texteArmoires, textureDuRole, zonesClient, type StyleClient } from "./client";
import { choixParDefaut, type Choix, type ConfigScene, type RoleFini, type Vue } from "./schema";
import { sectionsDe, SECTIONS_MENU, TITRES_SECTIONS, type SectionMenu } from "./sections";
import type { ZoneArmoires } from "./armoires";
import { CLES_CERAMIQUE, estStyleGadget, groupeStyle, type CleStyle, type SurfaceCeramique } from "./styles";
import { estSalleDeBain, stylesSdbPertinents } from "./salle-de-bain";
import { modulesActifs } from "../build";
import { CLES_MOULURES } from "./moulures-liste";
import { moulureSansObjet } from "./moulures";

export { SECTIONS_MENU, TITRES_SECTIONS, type SectionMenu } from "./sections";

/** Section d'une zone d'armoires quand la scène règle ses armoires zone par zone. */
export const SECTION_ZONE: Record<ZoneArmoires, "armoiresHaut" | "armoiresBas" | "ilot"> = { haut: "armoiresHaut", bas: "armoiresBas", ilot: "ilot" };
/** Section d'un groupe « mobilier » (luminaires, tabourets et chaises, éclairage des armoires). */
export function sectionDuMobilier(surface: string): SectionMenu {
  return surface === "armoires" ? "eclairageArmoires" : surface === "tabourets" || surface === "chaises" ? "assises" : "luminaires";
}

/** Sections propres à la page client (pas des choix de la scène) : toujours présentes, sauf masquées. */
export const SECTIONS_PAGE: readonly SectionMenu[] = ["notes", "images", "combinaisons"];

/**
 * Section du menu d'un rôle de fini. Salle de bain (`sdb`) : armoires, comptoir et poignées vont dans « Vanité » ; murs
 * et plancher dans « Murs et plancher ».
 */
export function sectionDuRole(role: RoleFini, sdb = false, parZone = false): SectionMenu {
  if (role === "ceramiqueDouche" || role === "plancherDouche") return "ceramiqueDouche";
  if (sdb) {
    if (role === "armoiresHaut" || role === "armoiresBas" || role === "armoiresIlot" || role === "comptoir" || role === "poignees") return "vanite";
    if (role === "murs" || role === "mursAccent" || role === "plancher") return "mursPlancher";
  }
  // armoires réglées zone par zone : une section par zone
  if (parZone && role === "armoiresHaut") return "armoiresHaut";
  if (parZone && role === "armoiresBas") return "armoiresBas";
  if (parZone && role === "armoiresIlot") return "ilot";
  switch (role) {
    case "armoiresHaut": case "armoiresBas": case "armoiresIlot": return "armoires";
    case "comptoir": return "comptoirs";
    case "dosseret": return "dosseret";
    case "plancher": return "plancher";
    case "murs": case "mursAccent": return "murs";
    case "poignees": return "poignees";
    default: return "details";
  }
}

/** Section du menu d'un style (`sdb` : la scène est une salle de bain). */
export function sectionDuStyle(k: CleStyle, sdb = false, parZone = false): SectionMenu {
  const g = groupeStyle(k);
  if (g?.groupe === "mobilier") return sectionDuMobilier(g.surface);
  if (estStyleGadget(k)) return "gadgets";
  if (g?.groupe === "equipements") return g.surface === "electros" ? "electros" : "evier";
  if (g?.groupe === "sdb") return g.surface;
  if (g?.surface === "ceramiqueDouche" || g?.surface === "plancherDouche") return "ceramiqueDouche";
  if (sdb && g?.surface === "plancher") return "mursPlancher";
  if (sdb && (k.startsWith("styleArmoires") || k === "formePoignees")) return "vanite";
  if (sdb && k === "finitionPeinture") return "mursPlancher";
  if (g) return g.surface as SectionMenu;
  if (parZone && (k === "styleArmoiresHaut" || k === "typeCoinHaut")) return "armoiresHaut";
  if (parZone && (k === "styleArmoiresBas" || k === "typeCoinBas")) return "armoiresBas";
  if (parZone && k === "styleArmoiresIlot") return "ilot";
  if (k.startsWith("styleArmoires") || k.startsWith("typeCoin")) return "armoires";
  if ((CLES_MOULURES as readonly string[]).includes(k)) return "moulures";
  if (k === "finitionPeinture") return "murs";
  if (k === "formePoignees") return "poignees";
  return "details";
}

/** Section du menu qui contient l'élément à faire clignoter (« zone:… », « role:… », « style:… », « mur:… », « ceramique:… »). */
export function sectionDuFlash(cle: string | null | undefined, sdb = false, parZone = false): SectionMenu | null {
  if (!cle) return null;
  const [type, ...reste] = cle.split(":");
  const v = reste.join(":");
  if (type === "zone") return "disposition";
  if (type === "mur") return "murs";
  if (type === "role") return sectionDuRole(v as RoleFini, sdb, parZone);
  if (type === "style") return sectionDuStyle(v as CleStyle, sdb, parZone);
  if (type === "ceramique") return v === "ceramiqueDouche" || v === "plancherDouche" ? "ceramiqueDouche" : v === "plancher" ? (sdb ? "mursPlancher" : "plancher") : "dosseret";
  if (type === "mobilier") return sectionDuMobilier(v);
  if (type === "equipement") return v === "electros" ? "electros" : "evier";
  return null;
}

export interface ReglageSection { id: SectionMenu; titre: string; ouverte: boolean; masquee: boolean }

/** Les sections dans l'ordre réglé (client.sections d'abord, puis les autres dans l'ordre standard). */
export function reglageSections(scene: Pick<ConfigScene, "client">): ReglageSection[] {
  const liste = scene.client.sections ?? [];
  const vus = new Set<SectionMenu>();
  const out: ReglageSection[] = [];
  for (const x of liste) {
    // un groupe (« armoires », ancien « eclairage ») couvre plusieurs sections, réglées pareil
    for (const id of sectionsDe(x.id)) {
      if (vus.has(id)) continue;
      vus.add(id);
      out.push({ id, titre: TITRES_SECTIONS[id], ouverte: !!x.ouverte, masquee: !!x.masquee });
    }
  }
  for (const id of SECTIONS_MENU) if (!vus.has(id)) out.push({ id, titre: TITRES_SECTIONS[id], ouverte: false, masquee: false });
  return out;
}

export function sectionMasquee(scene: Pick<ConfigScene, "client">, id: SectionMenu): boolean {
  return !!scene.client.sections?.some((x) => x.masquee && sectionsDe(x.id).includes(id));
}

/**
 * Céramique d'une surface montrée au client : format, pose et joint seulement si le fini choisi a un motif (pas une
 * dalle de quartz) ; format et joint : pas pour du bois. La hauteur du dosseret vaut toujours.
 */
export function ceramiqueClient(scene: ConfigScene, catalogue: FiniCatalogueEntree[], choix: Choix, surface: SurfaceCeramique): StyleClient[] {
  const tex = textureDuRole(scene, catalogue, choix, surface);
  const genre = tex ? MOTIF_PAR_TEXTURE[tex]?.genre : undefined;
  const k = CLES_CERAMIQUE[surface];
  return stylesClient(scene).filter((st) => { const g = groupeStyle(st.cle); return g?.groupe === "ceramique" && g.surface === surface; }).filter((st) => {
    if (st.cle === "hauteurDosseret" || st.cle === "finiCeramiqueDouche") return true;
    if (!genre) return false;
    // fini du carreau : céramique seulement (le zellige a déjà le sien, mais il peut être lustré ou mat)
    return genre !== "bois" || st.cle === k.pose;
  });
}

/** Contenu des sections de choix : ce que chaque section montre (le panneau et le résumé lisent la même chose). */
export interface ContenuMenu {
  zones: string[];
  /** Armoires réglées zone par zone (Haut / Bas / Îlot) : une section par zone ; sinon une seule section « Armoires ». */
  armoiresGroupees: boolean;
  /** Couleur et style de portes de chaque zone, par section (armoires réglées par zone seulement). */
  armoiresZones: Partial<Record<"armoiresHaut" | "armoiresBas" | "ilot", ArmoiresZoneClient>>;
  roles: Partial<Record<SectionMenu, RoleFini[]>>;
  styles: Partial<Record<SectionMenu, CleStyle[]>>;
  ceramique: Record<SurfaceCeramique, StyleClient[]>;
  /** La scène est une salle de bain (sections Douche, Vanité, Murs et plancher…). */
  sdb: boolean;
  murs: string[];
  /** Luminaires, tabourets, chaises (section « Éclairage et assises »). */
  mobilier: ReturnType<typeof mobilierClient>;
  /** Évier, robinet (section « Évier et robinet ») et électroménagers (section « Électroménagers »). */
  equipements: ReturnType<typeof equipementsClient>;
}

export function contenuMenu(scene: ConfigScene, catalogue: FiniCatalogueEntree[], choix: Choix): ContenuMenu {
  const armoires = armoiresClient(scene, catalogue, { variantes: choix.variantes });
  const groupees = clesArmoiresGroupees(armoires);
  const parZone = armoires.length > 0;
  const roles: ContenuMenu["roles"] = {};
  const styles: ContenuMenu["styles"] = {};
  // salle de bain : options selon les modules de la disposition choisie (bain choisi : pas d'options de douche)
  const sdb = estSalleDeBain(scene);
  const actifs = sdb ? modulesActifs(scene, choix).map((a) => a.module) : [];
  const pertinents = stylesSdbPertinents(actifs);
  const douche = actifs.some((m) => m.type === "douche");
  const bainCarrele = actifs.some((m) => m.type === "bain") && (choix.styles?.styleBain ?? scene.styles?.styleBain?.defaut ?? "encastre") !== "autoportant";
  for (const r of rolesClient(scene, catalogue)) {
    if (groupees.roles.has(r.role)) continue;
    if (sdb && r.role === "plancherDouche" && !douche) continue;
    if (sdb && r.role === "ceramiqueDouche" && !douche && !bainCarrele) continue;
    (roles[sectionDuRole(r.role, sdb, parZone)] ??= []).push(r.role);
  }
  for (const st of stylesClient(scene)) {
    const g = groupeStyle(st.cle);
    if ((g && g.groupe !== "sdb") || groupees.styles.has(st.cle)) continue;
    if (g?.groupe === "sdb" && !pertinents.has(st.cle)) continue;
    // moulures sans objet dans ce plan (pas d'armoires du haut, pas d'îlot…) : pas montrées
    if (moulureSansObjet(scene, choix, st.cle)) continue;
    (styles[sectionDuStyle(st.cle, sdb, parZone)] ??= []).push(st.cle);
  }
  const cerSdb = (surface: SurfaceCeramique) => {
    const liste = ceramiqueClient(scene, catalogue, choix, surface).filter((st) => !sdb || pertinents.has(st.cle));
    if (surface === "ceramiqueDouche" && !douche && !bainCarrele) return [];
    if (surface === "plancherDouche" && !douche) return [];
    return liste;
  };
  return {
    zones: zonesClient(scene).map((z) => z.id),
    armoiresGroupees: parZone,
    armoiresZones: Object.fromEntries(armoires.map((z) => [SECTION_ZONE[z.zone], z])),
    roles, styles,
    ceramique: {
      dosseret: ceramiqueClient(scene, catalogue, choix, "dosseret"), plancher: ceramiqueClient(scene, catalogue, choix, "plancher"),
      ceramiqueDouche: cerSdb("ceramiqueDouche"), plancherDouche: cerSdb("plancherDouche"),
    },
    sdb,
    murs: mursClient(scene, catalogue).map((m) => m.id),
    mobilier: mobilierClient(scene, choix),
    equipements: equipementsClient(scene, choix),
  };
}

function aDuContenu(id: SectionMenu, c: ContenuMenu): boolean {
  if (SECTIONS_PAGE.includes(id)) return true;
  if (id === "disposition") return c.zones.length > 0;
  if ((id === "armoiresHaut" || id === "armoiresBas" || id === "ilot") && c.armoiresZones[id]) return true;
  if (id === "murs" && c.murs.length) return true;
  if (id === "luminaires" || id === "assises" || id === "eclairageArmoires") return c.mobilier.some((g) => sectionDuMobilier(g.surface) === id);
  if (id === "evier") return c.equipements.some((g) => g.surface !== "electros");
  if (id === "electros") return c.equipements.some((g) => g.surface === "electros");
  if ((id === "dosseret" || id === "plancher") && !c.sdb && c.ceramique[id].length) return true;
  if (id === "mursPlancher" && c.sdb && c.ceramique.plancher.length) return true;
  if (id === "ceramiqueDouche" && (c.ceramique.ceramiqueDouche.length || c.ceramique.plancherDouche.length)) return true;
  return !!(c.roles[id]?.length || c.styles[id]?.length);
}

/** Résumé du choix courant d'une section (à droite de l'en-tête). Vide pour les sections propres à la page. */
export function resumeSection(id: SectionMenu, scene: ConfigScene, catalogue: FiniCatalogueEntree[], choix: Choix, c: ContenuMenu = contenuMenu(scene, catalogue, choix)): string {
  const finis = new Map(rolesClient(scene, catalogue).map((r) => [r.role, r]));
  const nomFini = (role: RoleFini) => finis.get(role)?.finis.find((f) => f.cle === choix.finis[role])?.nom ?? null;
  const tous = new Map(stylesClient(scene).map((x) => [x.cle, x]));
  const nomStyle = (k: CleStyle) => { const st = tous.get(k); if (!st) return null; const v = choix.styles?.[k] ?? st.defaut; return st.valeurs.find((x) => x.cle === v)?.nom ?? v; };
  const parties = (l: (string | null | undefined)[]) => [...new Set(l.filter((x): x is string => !!x))].join(", ");
  switch (id) {
    case "disposition":
      return parties(zonesClient(scene).map((z) => z.variantes?.find((v) => v.id === choix.variantes[z.id])?.titre));
    case "armoiresHaut":
    case "armoiresBas":
    case "ilot": {
      // « Marine, portes plates » (couleur et portes de la zone), puis le coin
      const z = c.armoiresZones[id];
      const t = z ? texteArmoires(scene, catalogue, choix).find((x) => x.zone === z.zone)?.texte : null;
      return parties([t, ...(c.roles[id] ?? []).map(nomFini), ...(c.styles[id] ?? []).map(nomStyle)]);
    }
    case "dosseret":
    case "plancher": {
      const nom = finis.has(id as RoleFini) ? nomFini(id as RoleFini) : null;
      return parties([nom, ...detailsSurface(scene, catalogue, choix, id).texte]);
    }
    case "murs": {
      const n = c.murs.length;
      return [parties([...(c.roles.murs ?? []).map(nomFini), ...(c.styles.murs ?? []).map(nomStyle)]), n ? `${n} mur${n > 1 ? "s" : ""} au choix` : ""].filter(Boolean).join(" · ");
    }
    case "ceramiqueDouche":
      return [
        parties([finis.has("ceramiqueDouche") && c.roles.ceramiqueDouche?.includes("ceramiqueDouche") ? nomFini("ceramiqueDouche") : null, ...detailsSurface(scene, catalogue, choix, "ceramiqueDouche").texte]),
        parties([finis.has("plancherDouche") && c.roles.ceramiqueDouche?.includes("plancherDouche") ? nomFini("plancherDouche") : null, ...(c.ceramique.plancherDouche.length ? detailsSurface(scene, catalogue, choix, "plancherDouche").texte : [])]),
      ].filter(Boolean).join(" · ");
    case "mursPlancher":
      return parties([...(c.roles.mursPlancher ?? []).map(nomFini), ...(c.ceramique.plancher.length ? detailsSurface(scene, catalogue, choix, "plancher").texte : []), ...(c.styles.mursPlancher ?? []).map(nomStyle)]);
    case "luminaires":
    case "assises":
    case "eclairageArmoires":
      // « Cloche, Laiton · Bois, Noyer » : style et fini de chaque groupe de la section
      return c.mobilier.filter((g) => sectionDuMobilier(g.surface) === id).map((g) => parties(g.styles.filter((st) => !st.cle.startsWith("nombre") && st.cle !== "encastres"
        // éclairage des armoires : sous les hauts et la couleur seulement (pas les oui / non)
        && (g.surface !== "armoires" || st.cle === "lumiereSousHauts" || st.cle === "temperatureDel")).map((st) => nomStyle(st.cle)))).filter(Boolean).join(" · ");
    case "evier":
    case "electros":
      // « À tablier, Granit noir · Commercial à ressort, Noir mat »
      return c.equipements.filter((g) => (id === "electros") === (g.surface === "electros")).map((g) => parties(g.styles.map((st) => nomStyle(st.cle)))).filter(Boolean).join(" · ");
    case "notes": case "images": case "combinaisons":
      return "";
    default:
      return parties([...(c.roles[id] ?? []).map(nomFini), ...(c.styles[id] ?? []).map(nomStyle)]);
  }
}

export interface SectionClient extends ReglageSection { resume: string }

/** Sections du menu montrées au client, dans l'ordre : avec du contenu et non masquées. */
export function menuClient(scene: ConfigScene, catalogue: FiniCatalogueEntree[], choix: Choix): SectionClient[] {
  const c = contenuMenu(scene, catalogue, choix);
  return reglageSections(scene).filter((x) => !x.masquee && aDuContenu(x.id, c)).map((x) => ({ ...x, resume: resumeSection(x.id, scene, catalogue, choix, c) }));
}

/** Sections ouvertes au départ : celles réglées « ouverte », sinon la première. Une seule si `une` (cellulaire). */
export function sectionsOuvertesAuDepart(sections: Pick<SectionClient, "id" | "ouverte">[], une = false): SectionMenu[] {
  const ouvertes = sections.filter((x) => x.ouverte).map((x) => x.id);
  const liste = ouvertes.length ? ouvertes : sections.slice(0, 1).map((x) => x.id);
  return une ? liste.slice(0, 1) : liste;
}

/** Vue montrée à l'ouverture : client.vueDepart si elle est visible au client, sinon la première vue visible. */
export function vueDepartClient(scene: Pick<ConfigScene, "vues" | "client">): Vue | undefined {
  const visibles = scene.vues.filter((v) => v.visibleClient !== false);
  return visibles.find((v) => v.id === scene.client.vueDepart) ?? visibles[0];
}

/** Vues du client dans l'ordre des boutons, la vue de départ en premier. */
export function vuesClientOrdonnees(scene: Pick<ConfigScene, "vues" | "client">): Vue[] {
  const visibles = scene.vues.filter((v) => v.visibleClient !== false);
  const d = vueDepartClient(scene);
  return d ? [d, ...visibles.filter((v) => v !== d)] : visibles;
}

/** Ce que le client verra à l'ouverture (outil MCP configurateur_vue_client). */
export function apparenceClient(scene: ConfigScene, catalogue: FiniCatalogueEntree[]) {
  const choix = choixParDefaut(scene);
  const menu = menuClient(scene, catalogue, choix);
  const ouvertes = new Set(sectionsOuvertesAuDepart(menu));
  const depart = vueDepartClient(scene);
  const c = contenuMenu(scene, catalogue, choix);
  return {
    textes: { titre: scene.client.titre, sousTitre: scene.client.sousTitre ?? null, intro: scene.client.intro ?? null, contact: scene.client.contact ?? null },
    vueDepart: depart ? { id: depart.id, titre: depart.titre, reglee: !!scene.client.vueDepart && scene.client.vueDepart === depart.id } : null,
    vues: vuesClientOrdonnees(scene).slice(0, 4).map((v) => ({ id: v.id, titre: v.titre })),
    vuesCachees: scene.vues.filter((v) => v.visibleClient === false).map((v) => v.id),
    ambiance: scene.client.ambiance ?? "jour",
    menu: menu.map((x) => ({ id: x.id, titre: x.titre, ouverteAuDepart: ouvertes.has(x.id), resume: x.resume || null })),
    sectionsMasquees: reglageSections(scene).filter((x) => x.masquee).map((x) => x.id),
    sectionsSansContenu: reglageSections(scene).filter((x) => !x.masquee && !aDuContenu(x.id, c)).map((x) => x.id),
    sectionsReglees: !!scene.client.sections?.length,
  };
}

/**
 * Nom court d'une pièce pour le sélecteur « Vos pièces » (plusieurs configurateurs d'un même client) : la première
 * pièce non de contexte de la scène (« Cuisine »), sinon le titre de la page client.
 */
export function nomDePiece(scene: Pick<ConfigScene, "pieces" | "client">): string {
  return scene.pieces.find((p) => !p.contexte)?.nom ?? scene.client.titre;
}

/** Libellés des pièces d'un lien : noms courts, ou titres de page s'ils se répètent (deux « Cuisine »). */
export function libellesPieces(scenes: Pick<ConfigScene, "pieces" | "client">[]): string[] {
  const noms = scenes.map(nomDePiece);
  return noms.map((n, i) => (noms.filter((x) => x === n).length > 1 ? scenes[i].client.titre : n));
}
