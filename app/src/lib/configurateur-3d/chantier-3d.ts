/**
 * Après la signature : la 3D signée nourrit le chantier (I3 liste d'achat, I4 tâches du Gantt ; plan « la suite »).
 * Module PUR (testé) : métré de la version signée + liens du catalogue → lignes d'achat prévues et écarts avec la liste
 * existante ; métré + spécialités présentes + taux de production → tâches proposées, durées et dépendances.
 *
 * Liste d'achat : une ligne par ligne du métré reprise dans l'estimation (pourEstimation), clé stable
 * `sourceRef = "3d:<clé du métré>"`, origine CONFIGURATEUR_3D. Relancer ne fait jamais de doublon : une ligne 3D encore
 * À ACHETER, hors bon de commande et jamais modifiée à la main est mise à jour ; les autres restent telles quelles
 * (commandée, reçue, sur un bon, modifiée ou annulée par l'équipe). Une ligne 3D qui n'est plus prévue est annulée
 * (mêmes conditions).
 *
 * Tâches : proposées seulement (aperçu), puis ajoutées au plan SANS jamais toucher aux tâches existantes ; une tâche
 * 3D déjà au plan (même sourceRef) n'est pas recréée.
 */

import type { LigneMetre, Metre } from "./metre";
import { convertir, normaliserUnite } from "./estimation-3d";
import type { SectionDevis } from "./devis-specialites";

// ------------------------------------------------------------------ liste d'achat

export const ORIGINE_3D = "CONFIGURATEUR_3D";
export const PREFIXE_REF_3D = "3d:";

/** Produit du catalogue relié à un fini (« famille/clé »). */
export interface LienAchat {
  materialId: string | null;
  /** Nom du matériau (ou du produit) du catalogue. */
  nom: string;
  unite: string;
  vendorId: string | null;
  vendorNom: string | null;
  /** Prix unitaire estimé dans l'unité du matériau (interne). */
  prix: number | null;
}

export interface AchatPrevu3d {
  sourceRef: string;
  description: string;
  quantite: number;
  unite: string;
  materialId: string | null;
  vendorId: string | null;
  vendorNom: string | null;
  prixUnitaireEstime: number | null;
  mode: "RAMASSAGE" | "SOUS_TRAITANT";
  note: string;
  aPreciser: boolean;
}

/** Postes fabriqués par un sous-traitant (ébéniste, comptoir sur gabarit). */
const SOUS_TRAITES = /^(armoires:|comptoir)/;

const nb = (n: number) => n.toLocaleString("fr-CA", { maximumFractionDigits: 2 });

/** Clé « famille/clé » du fini d'une ligne du métré (null = aucun fini). */
export function cleFiniLigne(l: LigneMetre, familleDuRole: (role: string) => string | null): string | null {
  if (!l.role || !l.fini) return null;
  const f = familleDuRole(l.role);
  return f ? `${f}/${l.fini.cle}` : null;
}

/**
 * Lignes d'achat prévues depuis le métré de la version signée. `liens` : produit relié à chaque fini (absent = à
 * préciser) ; `familleDuRole` : famille du catalogue d'un rôle de la scène ; `version` : version signée (note).
 */
export function achatsPrevus3d(metre: Metre, liens: Map<string, LienAchat | null>, familleDuRole: (role: string) => string | null, version: number): AchatPrevu3d[] {
  const out: AchatPrevu3d[] = [];
  for (const l of metre.lignes) {
    if (!l.pourEstimation || l.quantiteCommande <= 0) continue;
    const cle = cleFiniLigne(l, familleDuRole);
    const lien = cle ? liens.get(cle) ?? null : null;
    const fini = l.fini ? [l.fini.nom, ...l.fini.details].filter(Boolean).join(", ") : null;
    const notes = [`Configurateur 3D, version ${version} signée : ${nb(l.quantiteNette)} ${l.unite} net${l.perte ? ` + ${nb(l.perte)} % de perte` : ""}`];
    if (l.note) notes.push(l.note);
    const mode = SOUS_TRAITES.test(l.cle) ? "SOUS_TRAITANT" : "RAMASSAGE";
    if (lien) {
      const c = convertir(l, { code: "", nom: lien.nom, unite: lien.unite });
      if (c.avertissement) notes.push(c.avertissement);
      out.push({
        sourceRef: PREFIXE_REF_3D + l.cle, description: `${l.poste} : ${lien.nom}${fini && fini !== lien.nom ? ` (${fini})` : ""}`.slice(0, 300),
        quantite: c.quantite, unite: normaliserUnite(lien.unite) === l.unite ? l.unite : lien.unite, materialId: lien.materialId, vendorId: lien.vendorId, vendorNom: lien.vendorNom,
        prixUnitaireEstime: lien.prix, mode, note: notes.join(" ; ").slice(0, 1000), aPreciser: false,
      });
    } else {
      out.push({
        sourceRef: PREFIXE_REF_3D + l.cle, description: `${l.poste} : ${fini ?? "fini à choisir"} — à préciser`.slice(0, 300),
        quantite: l.quantiteCommande, unite: l.unite, materialId: null, vendorId: null, vendorNom: null, prixUnitaireEstime: null, mode,
        note: [...notes, "aucun produit du catalogue relié à ce fini"].join(" ; ").slice(0, 1000), aPreciser: true,
      });
    }
  }
  return out;
}

/** Ligne de la liste d'achat existante (champs utiles à la comparaison). */
export interface AchatExistant {
  id: string;
  origine: string;
  sourceRef: string | null;
  description: string;
  quantite: number;
  unite: string;
  materialId: string | null;
  vendorId: string | null;
  statut: string;
  modifieManuellement: boolean;
  purchaseOrderId: string | null;
}

export type GenreEcartAchat = "ajout" | "maj" | "remplacer" | "annuler" | "inchange" | "garde";

export interface EcartAchat3d {
  genre: GenreEcartAchat;
  sourceRef: string;
  texte: string;
  /** Ligne existante visée (maj, remplacer, annuler, inchange, garde). */
  id?: string;
  prevu?: AchatPrevu3d;
}

/** Ligne 3D qu'on peut encore toucher : à acheter, hors bon de commande, jamais modifiée à la main. */
export function achatModifiable(e: AchatExistant): boolean {
  return e.statut === "A_ACHETER" && !e.purchaseOrderId && !e.modifieManuellement;
}

function raisonGarde(e: AchatExistant): string {
  if (e.statut === "ANNULE") return "annulée";
  if (e.statut === "COMMANDE") return "déjà commandée";
  if (e.statut === "RECU") return "déjà reçue";
  if (e.purchaseOrderId) return "sur un bon de commande";
  return "modifiée à la main";
}

/** Écarts entre les lignes prévues et la liste du projet (lignes d'origine 3D seulement ; les autres ne comptent pas). */
export function ecartsAchats3d(prevus: AchatPrevu3d[], existants: AchatExistant[]): EcartAchat3d[] {
  const lignes3d = existants.filter((e) => e.origine === ORIGINE_3D && e.sourceRef?.startsWith(PREFIXE_REF_3D));
  const out: EcartAchat3d[] = [];
  const vues = new Set<string>();
  for (const p of prevus) {
    const memes = lignes3d.filter((e) => e.sourceRef === p.sourceRef);
    memes.forEach((e) => vues.add(e.id));
    const modifiable = memes.find(achatModifiable);
    if (!memes.length) { out.push({ genre: "ajout", sourceRef: p.sourceRef, prevu: p, texte: `Ajout : ${p.description} — ${nb(p.quantite)} ${p.unite}` }); continue; }
    if (!modifiable) {
      const e = memes[0];
      out.push({ genre: "garde", sourceRef: p.sourceRef, id: e.id, prevu: p, texte: `Gardée telle quelle (${raisonGarde(e)}) : ${e.description}` });
      continue;
    }
    const e = modifiable;
    if ((e.materialId ?? null) !== (p.materialId ?? null)) {
      out.push({ genre: "remplacer", sourceRef: p.sourceRef, id: e.id, prevu: p, texte: `Produit changé : ${e.description} → ${p.description}` });
      continue;
    }
    const diffs: string[] = [];
    if (Math.abs(e.quantite - p.quantite) > 1e-6 || e.unite !== p.unite) diffs.push(`${nb(e.quantite)} ${e.unite} → ${nb(p.quantite)} ${p.unite}`);
    if (e.description !== p.description) diffs.push("description");
    if ((e.vendorId ?? null) !== (p.vendorId ?? null) && p.vendorId) diffs.push("fournisseur");
    out.push(diffs.length
      ? { genre: "maj", sourceRef: p.sourceRef, id: e.id, prevu: p, texte: `Mise à jour : ${p.description} (${diffs.join(", ")})` }
      : { genre: "inchange", sourceRef: p.sourceRef, id: e.id, prevu: p, texte: `Inchangée : ${p.description} — ${nb(p.quantite)} ${p.unite}` });
  }
  const refsPrevues = new Set(prevus.map((p) => p.sourceRef));
  for (const e of lignes3d) {
    if (vues.has(e.id) || refsPrevues.has(e.sourceRef!)) continue;
    if (e.statut === "ANNULE") continue;
    out.push(achatModifiable(e)
      ? { genre: "annuler", sourceRef: e.sourceRef!, id: e.id, texte: `Annulée (plus dans la 3D signée) : ${e.description}` }
      : { genre: "garde", sourceRef: e.sourceRef!, id: e.id, texte: `Plus dans la 3D signée, gardée (${raisonGarde(e)}) : ${e.description}` });
  }
  return out;
}

// ------------------------------------------------------------------ tâches du Gantt

/** Taux d'une tâche type (WorkTask) : unités par heure-personne. */
export interface TauxTache {
  code: string;
  nom: string;
  unite: string;
  tauxProduction: number;
  equipeOptimale: number;
  heuresMinimum: number;
  tempsSechageH: number | null;
}

/** Valeurs de départ (seed de l'estimateur V2) si l'entreprise n'a pas la tâche type. */
export const TAUX_DEPART: Record<string, TauxTache> = {
  DEMOLITION_PLANCHER: { code: "DEMOLITION_PLANCHER", nom: "Démolition plancher", unite: "pi²", tauxProduction: 40, equipeOptimale: 2, heuresMinimum: 0, tempsSechageH: null },
  PEINTURE: { code: "PEINTURE", nom: "Peinture", unite: "pi²", tauxProduction: 60, equipeOptimale: 2, heuresMinimum: 0, tempsSechageH: 4 },
  INSTALL_ARMOIRE: { code: "INSTALL_ARMOIRE", nom: "Installation d'armoires", unite: "caisson", tauxProduction: 0.6, equipeOptimale: 2, heuresMinimum: 0, tempsSechageH: null },
  MEMBRANE: { code: "MEMBRANE", nom: "Membrane", unite: "pi²", tauxProduction: 30, equipeOptimale: 2, heuresMinimum: 0, tempsSechageH: 12 },
  CERAMIQUE_POSE: { code: "CERAMIQUE_POSE", nom: "Pose de céramique", unite: "pi²", tauxProduction: 10, equipeOptimale: 2, heuresMinimum: 0, tempsSechageH: 24 },
  COULIS: { code: "COULIS", nom: "Coulis", unite: "pi²", tauxProduction: 40, equipeOptimale: 2, heuresMinimum: 0, tempsSechageH: null },
  PLANCHER_FLOTTANT: { code: "PLANCHER_FLOTTANT", nom: "Plancher flottant", unite: "pi²", tauxProduction: 30, equipeOptimale: 2, heuresMinimum: 0, tempsSechageH: null },
  PLINTHES: { code: "PLINTHES", nom: "Plinthes", unite: "pi lin.", tauxProduction: 25, equipeOptimale: 2, heuresMinimum: 0, tempsSechageH: null },
  NETTOYAGE_FIN: { code: "NETTOYAGE_FIN", nom: "Nettoyage de fin", unite: "pièce", tauxProduction: 0.5, equipeOptimale: 1, heuresMinimum: 0, tempsSechageH: null },
};
export const CODES_TACHES_3D = Object.keys(TAUX_DEPART);

export const HEURES_PAR_JOUR = 8;
/** Délai de fabrication du comptoir entre le gabarit et la pose (jours ouvrables), par défaut. */
export const DELAI_COMPTOIR_DEFAUT = 10;
/** Démolition des armoires existantes : heures-personne par caisson de la nouvelle cuisine (repère, à corriger). */
export const HEURES_DEMOLITION_PAR_CAISSON = 0.5;

export interface TachePrevue3d {
  sourceRef: string;
  nom: string;
  /** Tâche type principale (null = forfait ou sous-traitant). */
  workTaskCode: string | null;
  quantite: number | null;
  unite: string | null;
  heures: number | null;
  dureeJours: number;
  /** Comment la durée est obtenue (montré dans l'aperçu). */
  calcul: string;
  sousTraitant: boolean;
}

export interface DependancePrevue3d { de: string; vers: string; lagJours: number }

export interface OptionsTaches3d {
  demolition?: boolean;
  delaiComptoirJours?: number;
}

export interface PlanTaches3d {
  taches: TachePrevue3d[];
  dependances: DependancePrevue3d[];
  hypotheses: string[];
}

const ref = (k: string) => PREFIXE_REF_3D + k;
const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Tâches proposées depuis le métré de la version signée et les spécialités présentes (`sections` : devisParSpecialite).
 * Durée = heures-personne (quantité ÷ taux, au moins le minimum de la tâche type) ÷ (équipe optimale × 8 h), arrondie
 * au jour supérieur, au moins 1 jour. Le temps de séchage d'une tâche (12 h et plus) devient un décalage sur la suivante.
 */
export function tachesPrevues3d(metre: Metre, sections: Partial<Record<SectionDevis, string[]>>, taux: Record<string, TauxTache>, opts: OptionsTaches3d = {}): PlanTaches3d {
  const t = (code: string) => taux[code] ?? TAUX_DEPART[code];
  const taches: TachePrevue3d[] = [];
  const dependances: DependancePrevue3d[] = [];
  const hypotheses: string[] = [];
  const sechage = new Map<string, number>();
  const q = (cle: string) => metre.lignes.find((l) => l.cle === cle);

  /** Tâche calculée par une ou plusieurs tâches types (quantité, code) ; la première donne l'équipe. */
  const calculee = (k: string, nom: string, parts: { code: string; quantite: number }[]) => {
    const ps = parts.filter((p) => p.quantite > 0);
    if (!ps.length) return null;
    const base = t(ps[0].code);
    let heures = 0;
    const morceaux: string[] = [];
    for (const p of ps) {
      const x = t(p.code);
      const h = Math.max(x.heuresMinimum, p.quantite / Math.max(x.tauxProduction, 1e-6));
      heures += h;
      morceaux.push(`${nb(p.quantite)} ${x.unite} ÷ ${nb(x.tauxProduction)}/h = ${nb(r2(h))} h`);
    }
    const equipe = Math.max(1, base.equipeOptimale);
    const duree = Math.max(1, Math.ceil(heures / (equipe * HEURES_PAR_JOUR) - 1e-9));
    const s = Math.max(...ps.map((p) => t(p.code).tempsSechageH ?? 0));
    if (s >= 12) sechage.set(ref(k), Math.ceil(s / 24));
    const tache: TachePrevue3d = {
      sourceRef: ref(k), nom, workTaskCode: base.code, quantite: r2(ps[0].quantite), unite: base.unite, heures: r2(heures), dureeJours: duree,
      calcul: `${morceaux.join(" + ")} ; équipe de ${equipe} × ${HEURES_PAR_JOUR} h → ${duree} jour${duree > 1 ? "s" : ""}${s >= 12 ? ` ; séchage ${nb(s)} h` : ""}`, sousTraitant: false,
    };
    taches.push(tache);
    return tache.sourceRef;
  };
  const forfait = (k: string, nom: string, jours: number, calcul: string, sousTraitant = false) => {
    taches.push({ sourceRef: ref(k), nom, workTaskCode: null, quantite: null, unite: null, heures: null, dureeJours: jours, calcul, sousTraitant });
    return ref(k);
  };
  const lier = (de: string | null | undefined, vers: string | null | undefined, lag = 0) => {
    if (de && vers && de !== vers) dependances.push({ de, vers, lagJours: lag + (sechage.get(de) ?? 0) });
  };

  const caissons = metre.caissons.reduce((s, c) => s + c.nombre, 0);
  const plancher = q("plancher");
  const plancherCeramique = !!plancher && plancher.clePerte !== "plancher";
  const dosseret = q("dosseret");
  const dosseretDalle = !!dosseret && dosseret.clePerte === "comptoir";
  const peinture = metre.lignes.filter((l) => l.cle.startsWith("peinture:")).reduce((s, l) => s + l.quantiteNette, 0);
  const comptoir = metre.lignes.some((l) => l.cle === "comptoir" || l.cle === "comptoir-ilot");
  // moulures : la ligne d'avant, ou les lignes par type (scene/moulures.ts) en pi lin. additionnées
  const parType = metre.lignes.filter((l) => l.cle.startsWith("moulures:") && l.unite === "pi lin.");
  const moulures = q("moulures") ?? (parType.length ? { quantiteNette: parType.reduce((x, l) => x + l.quantiteNette, 0) } : undefined);
  const delai = Math.max(0, Math.round(opts.delaiComptoirJours ?? DELAI_COMPTOIR_DEFAUT));

  // 1. démolition (armoires existantes, plancher)
  let demo: string | null = null;
  if (opts.demolition !== false && (caissons > 0 || plancher)) {
    const hArm = caissons * HEURES_DEMOLITION_PAR_CAISSON;
    const parts = plancher ? [{ code: "DEMOLITION_PLANCHER", quantite: plancher.quantiteNette }] : [];
    const x = t("DEMOLITION_PLANCHER");
    const hPl = plancher ? Math.max(x.heuresMinimum, plancher.quantiteNette / Math.max(x.tauxProduction, 1e-6)) : 0;
    const heures = hArm + hPl;
    const duree = Math.max(1, Math.ceil(heures / (Math.max(1, x.equipeOptimale) * HEURES_PAR_JOUR) - 1e-9));
    taches.push({
      sourceRef: ref("demolition"), nom: plancher ? "Démolition (armoires existantes et plancher)" : "Démolition (armoires existantes)", workTaskCode: parts.length ? "DEMOLITION_PLANCHER" : null,
      quantite: plancher ? r2(plancher.quantiteNette) : null, unite: plancher ? x.unite : null, heures: r2(heures), dureeJours: duree,
      calcul: `${caissons} caisson(s) × ${nb(HEURES_DEMOLITION_PAR_CAISSON)} h${plancher ? ` + ${nb(plancher.quantiteNette)} pi² ÷ ${nb(x.tauxProduction)}/h` : ""} = ${nb(r2(heures))} h ; équipe de ${x.equipeOptimale} → ${duree} jour${duree > 1 ? "s" : ""}`,
      sousTraitant: false,
    });
    demo = ref("demolition");
    hypotheses.push(`Démolition des armoires existantes : ${nb(HEURES_DEMOLITION_PAR_CAISSON)} h-personne par caisson de la nouvelle cuisine (repère).`);
  }

  // 2. entrées de plomberie et d'électricité (sous-traitants)
  const plo = sections.plomberie?.length ? forfait("plomberie-brute", "Plomberie : entrées et drains", 1, "sous-traitant, 1 jour (repère)", true) : null;
  const ele = sections.electricite?.length ? forfait("electricite-brute", "Électricité : filage et boîtes", 1, "sous-traitant, 1 jour (repère)", true) : null;
  lier(demo, plo);
  lier(demo, ele);

  // 3. peinture (avant les armoires)
  const pei = calculee("peinture", "Peinture des murs", [{ code: "PEINTURE", quantite: peinture }]);
  for (const p of [plo, ele]) lier(p, pei);
  if (!plo && !ele) lier(demo, pei);

  // 4. pose des armoires (par caisson)
  const arm = calculee("armoires", "Pose des armoires", [{ code: "INSTALL_ARMOIRE", quantite: caissons }]);
  if (arm) {
    if (pei) lier(pei, arm);
    else { for (const p of [plo, ele]) lier(p, arm); if (!plo && !ele) lier(demo, arm); }
  }
  const avantFinitions = arm ?? pei ?? ele ?? plo ?? demo;

  // 5. comptoir : gabarit, fabrication, pose
  let gab: string | null = null, cpt: string | null = null;
  if (comptoir) {
    gab = forfait("comptoir-gabarit", "Gabarit du comptoir", 1, "1 jour (prise de gabarit après la pose des armoires)", true);
    lier(avantFinitions, gab);
    cpt = forfait("comptoir-pose", "Pose du comptoir", 1, `1 jour, après ${delai} jours ouvrables de fabrication`, true);
    lier(gab, cpt, delai);
    hypotheses.push(`Comptoir : ${delai} jours ouvrables de fabrication entre le gabarit et la pose (réglable).`);
  }

  // 6. dosseret
  let dos: string | null = null;
  if (dosseret) {
    dos = dosseretDalle
      ? forfait("dosseret", "Pose du dosseret (dalle)", 1, "1 jour, avec le comptoir", true)
      : calculee("dosseret", "Céramique du dosseret", [{ code: "CERAMIQUE_POSE", quantite: dosseret.quantiteNette }, { code: "COULIS", quantite: dosseret.quantiteNette }]);
    lier(cpt ?? avantFinitions, dos);
  }

  // 7. plancher (autour des armoires : le métré ne compte pas le dessous des caissons)
  let pla: string | null = null;
  if (plancher) {
    pla = plancherCeramique
      ? calculee("plancher", "Céramique du plancher", [{ code: "CERAMIQUE_POSE", quantite: plancher.quantiteNette }, { code: "MEMBRANE", quantite: plancher.quantiteNette }, { code: "COULIS", quantite: plancher.quantiteNette }])
      : calculee("plancher", "Pose du plancher", [{ code: "PLANCHER_FLOTTANT", quantite: plancher.quantiteNette }]);
    lier(arm ?? pei ?? demo, pla);
  }

  // 8. moulures
  const mou = moulures ? calculee("moulures", q("moulures") ? "Plinthes et cadrages" : "Moulures (plinthes, cadrages, couronne…)", [{ code: "PLINTHES", quantite: moulures.quantiteNette }]) : null;
  lier(pla ?? arm ?? pei, mou);

  // 9. raccordements
  const ploF = plo ? forfait("plomberie-finition", "Plomberie : évier, robinet et lave-vaisselle", 1, "sous-traitant, 1 jour (repère)", true) : null;
  lier(cpt ?? avantFinitions, ploF);
  const eleF = ele ? forfait("electricite-finition", "Électricité : raccordements et plaques", 1, "sous-traitant, 1 jour (repère)", true) : null;
  lier(dos ?? cpt ?? avantFinitions, eleF);

  // 10. nettoyage de fin
  const finales = [ploF, eleF, mou, pla, dos, cpt].filter((x): x is string => !!x);
  if (taches.length) {
    const net = calculee("nettoyage", "Nettoyage de fin de chantier", [{ code: "NETTOYAGE_FIN", quantite: 1 }]);
    const sans = finales.length ? finales : [avantFinitions].filter((x): x is string => !!x && x !== net);
    // seulement les tâches qui n'ont pas déjà un successeur parmi les finales
    for (const f of sans) if (!dependances.some((d) => d.de === f && sans.includes(d.vers))) lier(f, net);
  }
  hypotheses.push("Plomberie et électricité : un jour pour les entrées, un jour pour les raccordements (sous-traitants, à ajuster).");
  return { taches, dependances, hypotheses };
}

export interface TachePlacee3d extends TachePrevue3d { debut: string; fin: string }

/**
 * Dates au plus tôt (jours ouvrables) : chaque tâche commence après la fin de ses prédécesseurs + décalage. Fonctions
 * de calendrier passées par l'appelant (lib/planning : computeEndDate, shiftBusinessDays, nextBusinessDay).
 */
export function placerTaches3d(
  plan: PlanTaches3d,
  debut: Date,
  cal: { fin: (d: Date, jours: number) => Date; decaler: (d: Date, n: number) => Date; prochain: (d: Date) => Date },
): TachePlacee3d[] {
  const jour = (d: Date) => d.toISOString().slice(0, 10);
  const fins = new Map<string, Date>();
  const debuts = new Map<string, Date>();
  const restantes = [...plan.taches];
  let garde = 0;
  while (restantes.length && garde++ < 1000) {
    const i = restantes.findIndex((x) => plan.dependances.filter((d) => d.vers === x.sourceRef).every((d) => fins.has(d.de)));
    const x = restantes.splice(i < 0 ? 0 : i, 1)[0];
    let d0 = cal.prochain(debut);
    for (const dep of plan.dependances.filter((d) => d.vers === x.sourceRef)) {
      const f = fins.get(dep.de);
      if (!f) continue;
      const min = cal.decaler(f, dep.lagJours + 1);
      if (min > d0) d0 = min;
    }
    debuts.set(x.sourceRef, d0);
    fins.set(x.sourceRef, cal.fin(d0, x.dureeJours));
  }
  return plan.taches.map((x) => ({ ...x, debut: jour(debuts.get(x.sourceRef)!), fin: jour(fins.get(x.sourceRef)!) }));
}
