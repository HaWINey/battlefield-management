/**
 * Moteur d'estimation V2 (plan 12, §4) — FONCTION PURE, sans accès base : le catalogue est chargé avant.
 * Lignes (assemblage × mesures) → tâches, matériaux, équipement, sous-traitance → planification jour par jour
 * → coûts → prix, marge, taxes, forfait. Les règles Rn citées sont celles de docs/plan/12-builder-soumission.md.
 */
import { fusionnerEtapes } from "./etapes-client";
import { evaluer, evaluerNombre, ErreurFormule, type Variables } from "./formule";
import type { AjustementOption,
  Catalogue, EntreeEstimation, LigneEstimation, MateriauCatalogue, OptionEstimation, PrixMateriau, ResultatEstimation, ResultatOption, TacheCatalogue,
} from "./types";

const JOUR_MS = 86_400_000;
/** Arrondi au cent « half-up » (R20 : une seule fois, à la ligne). */
/** Référence d'un coût de sous-traitant posé pour CE projet (demande de prix de projet), sans ligne de recette. */
export const PREFIXE_PRIX_PROJET = "projet:";

export const r2 = (x: number) => Math.round((x + Number.EPSILON) * 100) / 100;
const r4 = (x: number) => Math.round(x * 10000) / 10000;

/**
 * R6 — Quantité d'achat : multiple supérieur de l'incrément (0,5 t, 1 sac, 100 pi² à la palette). Tolérance de 1 %
 * de l'incrément pour absorber les décimales de calcul (15,501 t → 15,5 t, pas 16 t) — DECISIONS.md.
 */
export function arrondiAchat(quantite: number, increment: number): number {
  if (quantite <= 0) return 0;
  if (!(increment > 0)) return r4(quantite);
  return r4(Math.max(1, Math.ceil((quantite - increment * 0.01) / increment)) * increment);
}

/** R12 — Location : combinaison la moins chère de mois, semaines et jours pour `jours` jours. */
export function meilleureLocation(jours: number, t: { jour?: number | null; semaine?: number | null; mois?: number | null }): { cout: number; tarif: string } | null {
  const d = Math.ceil(jours);
  if (d <= 0) return { cout: 0, tarif: "aucun" };
  let meilleur: { cout: number; tarif: string } | null = null;
  const essayer = (cout: number, tarif: string) => { if (Number.isFinite(cout) && (!meilleur || cout < meilleur.cout - 1e-9)) meilleur = { cout: r2(cout), tarif }; };
  const J = t.jour ?? Infinity, S = t.semaine ?? Infinity, M = t.mois ?? Infinity;
  for (let m = 0; m <= Math.ceil(d / 30); m++) {
    for (let s = 0; s <= Math.ceil(Math.max(0, d - m * 30) / 7); s++) {
      const reste = Math.max(0, d - m * 30 - s * 7);
      const cout = (m ? m * M : 0) + (s ? s * S : 0) + (reste ? reste * J : 0);
      const tarif = [m ? `${m} mois` : "", s ? `${s} semaine${s > 1 ? "s" : ""}` : "", reste ? `${reste} jour${reste > 1 ? "s" : ""}` : ""].filter(Boolean).join(" + ");
      essayer(cout, tarif);
    }
  }
  return meilleur;
}

/** R13/R14/R49 — Prix retenu pour un fournisseur : meilleur rang de source, puis le plus récent. */
export function prixRetenu(prix: PrixMateriau[]): PrixMateriau | null {
  return [...prix].sort((a, b) => a.rangSource - b.rangSource || b.date.localeCompare(a.date))[0] ?? null;
}

const ageJours = (date: string, maintenant: string) => Math.floor((Date.parse(maintenant) - Date.parse(`${date}T12:00:00Z`)) / JOUR_MS);

interface TacheAgregee { tache: TacheCatalogue; quantite: number; heuresBrutes: number; facteur: number }

/** Multiplicateur des facteurs applicables à une catégorie de tâche (R7). */
function multiplicateur(cat: Catalogue, facteurs: Record<string, string>, categorie: string): number {
  let m = 1;
  for (const [code, valeur] of Object.entries(facteurs)) {
    const f = cat.facteurs[code];
    if (!f || (f.categoriesTaches.length && !f.categoriesTaches.includes(categorie))) continue;
    m *= f.choix.find((c) => c.valeur === valeur)?.multiplicateur ?? 1;
  }
  return m;
}

interface Collecte {
  taches: Map<string, TacheAgregee>;
  materiaux: Map<string, { mat: MateriauCatalogue; nette: number; brute: number }>;
  equipementsLignes: Map<string, number>;
  sousTraitance: Map<string, number>;
  forfaits: { libelle: string; quantite: number; montantUnitaire: number }[];
  etapes: string[];
  avertissements: string[];
  bloquants: string[];
  ajustements: NonNullable<ResultatOption["ajustements"]>;
  detailLignes: NonNullable<ResultatOption["detailLignes"]>;
  tachesAjustees: Set<string>;
  materiauxAjustes: Set<string>;
  /** Prix unitaire coûtant entré à la main, par id de matériau. */
  prixManuels: Map<string, number>;
  /** Somme des ajustements (+/−) du prix de vente avant taxes. */
  ajustementPrix: number;
}

/** R6/R7 — Évalue les lignes d'assemblage d'une option (conditions, quantités, pertes) et agrège. */
function collecter(cat: Catalogue, lignes: LigneEstimation[], facteursGlobaux: Record<string, string>): Collecte {
  const c: Collecte = { taches: new Map(), materiaux: new Map(), equipementsLignes: new Map(), sousTraitance: new Map(), forfaits: [], etapes: [], avertissements: [], bloquants: [], ajustements: [], detailLignes: [], tachesAjustees: new Set(), materiauxAjustes: new Set(), prixManuels: new Map(), ajustementPrix: 0 };
  for (const [i, l] of lignes.entries()) {
    const a = cat.assemblages[l.assemblyCode];
    if (!a) { c.bloquants.push(`Ligne ${i + 1} : assemblage inconnu « ${l.assemblyCode} »`); continue; }
    if (l.aConfirmer) c.bloquants.push(`${a.nom} : mesures proposées par l'IA — à vérifier puis confirmer`);
    if (l.mesureCarte) c.avertissements.push(`${a.nom} : mesuré sur la carte satellite (± 5 %) — à confirmer sur place`);
    if (l.aMesurer?.length) c.avertissements.push(`${a.nom} : ${l.aMesurer.map((k) => a.parametres.find((p) => p.cle === k)?.libelle ?? k).join(", ")} estimé(e) au relevé — à mesurer sur place`);
    const vars: Variables = { ...cat.constantes };
    for (const p of a.parametres) {
      const v = l.mesures[p.cle] ?? p.defaut;
      if (v === undefined || v === null || v === "") {
        if (p.type === "nombre" && p.requis) c.bloquants.push(`${a.nom} : mesure « ${p.libelle ?? p.cle} » manquante`);
        continue;
      }
      vars[p.cle] = v;
    }
    const facteurs = { ...facteursGlobaux, ...(l.facteursLigne ?? {}) };
    // Contributions de CETTE ligne (pour appliquer ses ajustements manuels avant l'agrégation).
    const tachesL = new Map<string, TacheAgregee>();
    const materiauxL = new Map<string, { mat: MateriauCatalogue; nette: number; brute: number }>();
    for (const al of [...a.lignes].sort((x, y) => x.ordre - y.ordre)) {
      try {
        if (al.condition && !evaluer(al.condition, vars)) continue;
        const q = evaluerNombre(al.quantiteFormule, vars);
        if (!(q > 0)) continue;
        const perte = al.perteFormule ? evaluerNombre(al.perteFormule, vars) : 0;
        if (al.type === "TACHE") {
          const t = cat.taches[al.ref];
          if (!t) { c.bloquants.push(`${a.nom} : tâche inconnue « ${al.ref} »`); continue; }
          const f = multiplicateur(cat, facteurs, t.categorie);
          const ag = tachesL.get(t.code) ?? { tache: t, quantite: 0, heuresBrutes: 0, facteur: f };
          ag.quantite += q;
          ag.heuresBrutes += (q / t.tauxProduction) * f;
          ag.facteur = Math.max(ag.facteur, f);
          tachesL.set(t.code, ag);
        } else if (al.type === "MATERIAU") {
          // « $materiauPave » : le matériau choisi dans le paramètre (type « materiau », R1).
          const ref = al.ref.startsWith("$") ? String(vars[al.ref.slice(1)] ?? "") : al.ref;
          const m = cat.materiaux[ref];
          if (!m) { c.bloquants.push(`${a.nom} : matériau inconnu « ${ref || al.ref} »`); continue; }
          const ag = materiauxL.get(m.id) ?? { mat: m, nette: 0, brute: 0 };
          ag.nette += q;
          ag.brute += q * (1 + perte);
          materiauxL.set(m.id, ag);
        } else if (al.type === "EQUIPEMENT") {
          c.equipementsLignes.set(al.ref, (c.equipementsLignes.get(al.ref) ?? 0) + q);
        } else if (al.type === "SOUS_TRAITANCE") {
          c.sousTraitance.set(al.ref, (c.sousTraitance.get(al.ref) ?? 0) + q);
        } else if (al.type === "FORFAIT") {
          c.forfaits.push({ libelle: al.libelle ?? al.ref, quantite: q, montantUnitaire: al.montantUnitaire ?? 0 });
        }
      } catch (e) {
        c.bloquants.push(`${a.nom} : formule invalide (${al.libelle ?? al.ref}) — ${e instanceof ErreurFormule ? e.message : "erreur"}`);
      }
    }
    c.detailLignes.push({
      ligne: i + 1,
      taches: [...tachesL.values()].map((t) => ({ code: t.tache.code, nom: t.tache.nom, heures: r4(t.heuresBrutes), unite: t.tache.unite, quantite: r4(t.quantite) })),
      materiaux: [...materiauxL.values()].map((m) => ({ ref: m.mat.id, nom: m.mat.nom, quantite: r4(m.nette), unite: m.mat.unite })),
    });
    appliquerAjustements(c, i, a.nom, l, tachesL, materiauxL);
    for (const [code, t] of tachesL) {
      const ag = c.taches.get(code);
      if (!ag) { c.taches.set(code, { ...t }); continue; }
      ag.quantite += t.quantite; ag.heuresBrutes += t.heuresBrutes; ag.facteur = Math.max(ag.facteur, t.facteur);
    }
    for (const [id, m] of materiauxL) {
      const ag = c.materiaux.get(id);
      if (!ag) { c.materiaux.set(id, { ...m }); continue; }
      ag.nette += m.nette; ag.brute += m.brute;
    }
    // Deux recettes dans une option : étapes fusionnées dans l'ordre des lignes, doublons (accents, casse) retirés.
    c.etapes = fusionnerEtapes([c.etapes, a.etapesClient]);
  }
  return c;
}

/**
 * Ajustements manuels d'une ligne (plan 12 : « valeur calculée corrigée à la main, motif obligatoire ») : la valeur
 * remplace le calcul de CETTE ligne. Sans motif → bloquant ; cible absente de la ligne → avertissement (ignoré).
 */
function appliquerAjustements(
  c: Collecte, i: number, nomAssemblage: string, l: LigneEstimation,
  tachesL: Map<string, TacheAgregee>, materiauxL: Map<string, { mat: MateriauCatalogue; nette: number; brute: number }>,
) {
  for (const aj of l.ajustements ?? []) {
    const champ = aj.champ ?? (aj.type === "TACHE" ? "heures" : aj.type === "PRIX" ? "montant" : "quantite");
    if (!Number.isFinite(aj.valeur) || (champ !== "montant" && aj.valeur < 0)) { c.bloquants.push(`${nomAssemblage} : ajustement manuel invalide (${aj.ref})`); continue; }
    if (aj.type === "PRIX") {
      c.ajustements.push({ ligne: i + 1, assemblage: nomAssemblage, type: "PRIX", ref: "LIGNE", nom: "Prix de vente de la ligne", champ: "montant", calcule: 0, valeur: aj.valeur, motif: aj.motif?.trim() || "Ajusté à l'écran" });
      c.ajustementPrix += aj.valeur;
    } else if (aj.type === "TACHE") {
      const t = tachesL.get(aj.ref);
      if (!t) { c.avertissements.push(`${nomAssemblage} : ajustement ignoré, la tâche « ${aj.ref} » n'est plus calculée par cette ligne`); continue; }
      c.ajustements.push({ ligne: i + 1, assemblage: nomAssemblage, type: "TACHE", ref: aj.ref, nom: t.tache.nom, champ: "heures", calcule: r4(t.heuresBrutes), valeur: aj.valeur, motif: aj.motif?.trim() || "Ajusté à l'écran" });
      t.heuresBrutes = aj.valeur;
      c.tachesAjustees.add(aj.ref);
    } else {
      const m = materiauxL.get(aj.ref);
      if (!m) { c.avertissements.push(`${nomAssemblage} : ajustement ignoré, le matériau « ${aj.ref} » n'est plus calculé par cette ligne`); continue; }
      if (champ === "prixUnitaire") {
        const catalogue = m.mat.prix.length ? Math.min(...m.mat.prix.map((p) => p.prixUnitaire)) : 0;
        c.ajustements.push({ ligne: i + 1, assemblage: nomAssemblage, type: "MATERIAU", ref: aj.ref, nom: m.mat.nom, champ: "prixUnitaire", calcule: r4(catalogue), valeur: aj.valeur, motif: aj.motif?.trim() || "Ajusté à l'écran" });
        c.prixManuels.set(aj.ref, aj.valeur);
      } else {
        c.ajustements.push({ ligne: i + 1, assemblage: nomAssemblage, type: "MATERIAU", ref: aj.ref, nom: m.mat.nom, champ: "quantite", calcule: r4(m.nette), valeur: aj.valeur, motif: aj.motif?.trim() || "Ajusté à l'écran" });
        const ratio = m.nette > 0 ? m.brute / m.nette : 1;
        m.nette = aj.valeur; m.brute = aj.valeur * ratio;
      }
      c.materiauxAjustes.add(aj.ref);
    }
  }
}

export interface Planification {
  jours: number;
  joursAttente: number;
  equipe: number;
  heuresPersonne: number;
  calendrier: { jour: number; attente: boolean; taches: { code: string; heures: number }[] }[];
}

/**
 * R8 — Planification jour par jour : tâches dans l'ordre (prérequis, ordre naturel), équipe = equipeOptimale de la
 * tâche dominante bornée par la taille max ; une tâche n'emploie pas plus que son equipeOptimale (le surplus avance la
 * suivante si ses prérequis sont faits) ; un temps de séchage décale les tâches qui en dépendent (jours d'attente).
 */
export function planifier(taches: { code: string; heures: number; tache: TacheCatalogue }[], heuresParJour: number, tailleMax: number, equipeImposee?: number): Planification {
  const actives = taches.filter((t) => t.heures > 0);
  if (!actives.length) return { jours: 0, joursAttente: 0, equipe: 0, heuresPersonne: 0, calendrier: [] };
  const dominante = [...actives].sort((a, b) => b.heures - a.heures)[0];
  const equipe = equipeImposee ?? Math.max(1, Math.min(tailleMax, Math.max(dominante.tache.equipeOptimale, ...actives.map((t) => t.tache.equipeMin))));
  const ordre = [...actives].sort((a, b) => a.tache.ordre - b.tache.ordre || a.code.localeCompare(b.code));
  const codes = new Set(ordre.map((t) => t.code));
  const reste = new Map(ordre.map((t) => [t.code, t.heures]));
  const finJour = new Map<string, number>(); // jour (index) où la tâche s'est terminée
  const disponibleLe = (t: TacheCatalogue, jour: number) =>
    t.prerequisCodes.filter((p) => codes.has(p)).every((p) => {
      const fin = finJour.get(p);
      if (fin === undefined) return false;
      const sechage = codes.has(p) ? (ordre.find((x) => x.code === p)!.tache.tempsSechageH ?? 0) : 0;
      // Fin en cours de journée + séchage : 12 h → lendemain ; 24 h → surlendemain (un jour d'attente).
      return sechage > 0 ? jour >= fin + 1 + Math.floor(sechage / 24) : jour >= fin;
    });
  const calendrier: Planification["calendrier"] = [];
  let joursAttente = 0;
  let dernierRemplissage = 1;
  for (let jour = 0; jour < 400 && [...reste.values()].some((h) => h > 1e-9); jour++) {
    let capacite = equipe * heuresParJour;
    const faits: { code: string; heures: number }[] = [];
    let progres = true;
    while (capacite > 1e-9 && progres) {
      progres = false;
      for (const t of ordre) {
        const r = reste.get(t.code)!;
        if (r <= 1e-9 || !disponibleLe(t.tache, jour)) continue;
        const dejaAujourdhui = faits.find((f) => f.code === t.code)?.heures ?? 0;
        const plafond = t.tache.equipeOptimale * heuresParJour - dejaAujourdhui;
        const donne = Math.min(r, plafond, capacite);
        if (donne <= 1e-9) continue;
        reste.set(t.code, r - donne);
        capacite -= donne;
        const f = faits.find((x) => x.code === t.code);
        if (f) f.heures += donne; else faits.push({ code: t.code, heures: donne });
        if (r - donne <= 1e-9) { finJour.set(t.code, jour); progres = true; }
        if (capacite <= 1e-9) break;
      }
    }
    if (!faits.length) joursAttente++;
    else dernierRemplissage = 1 - capacite / (equipe * heuresParJour);
    calendrier.push({ jour: jour + 1, attente: !faits.length, taches: faits.map((f) => ({ code: f.code, heures: r4(f.heures) })) });
  }
  const joursTravail = calendrier.filter((c) => !c.attente).length;
  // Dernier jour partiel arrondi au ½ jour supérieur.
  const jours = Math.max(0.5, joursTravail - 1 + Math.ceil(dernierRemplissage * 2 - 1e-9) / 2);
  return { jours, joursAttente, equipe, heuresPersonne: r4(actives.reduce((s, t) => s + t.heures, 0)), calendrier };
}

/**
 * 11d.1 — Indice de confiance : moyenne de trois parts (0–100), moins 2 points par ajustement manuel (max 10).
 * Mesures : ligne saisie ou relevée = 1, mesurée sur carte = 0,5, proposée par l'IA ou estimée au relevé = 0.
 * Prix : part du montant des matériaux à un prix ≤ 30 jours ET de rang 1–2 (facture, liste du fournisseur) ; ≤ 90 jours ou rang 3 = 0,5.
 * Heures : part des heures à taux CALIBRE (MANUEL = 0,5). Une part sans objet (aucun matériau…) vaut 100.
 */
export function indiceConfiance(
  lignes: LigneEstimation[], taches: { heures: number; source: string }[], materiaux: { montant: number; date: string | null; rang: number | null }[],
  nbAjustements: number, maintenant: string,
): NonNullable<ResultatOption["confiance"]> {
  const part = (items: { poids: number; valeur: number }[]) => {
    const total = items.reduce((s, i) => s + i.poids, 0);
    return total > 0 ? items.reduce((s, i) => s + i.poids * i.valeur, 0) / total : 1;
  };
  const mesures = part(lignes.map((l) => ({ poids: 1, valeur: l.aConfirmer || l.aMesurer?.length ? 0 : l.mesureCarte ? 0.5 : 1 })));
  const prix = part(materiaux.filter((m) => m.montant > 0).map((m) => {
    const age = m.date ? ageJours(m.date, maintenant) : Infinity;
    const rang = m.rang ?? 5;
    return { poids: m.montant, valeur: age <= 30 && rang <= 2 ? 1 : age <= 90 && rang <= 3 ? 0.5 : 0 };
  }));
  const heures = part(taches.filter((t) => t.heures > 0).map((t) => ({ poids: t.heures, valeur: t.source === "CALIBRE" ? 1 : t.source === "MANUEL" ? 0.5 : 0 })));
  const ajustements = Math.min(10, nbAjustements * 2);
  const pct = (x: number) => Math.round(x * 100);
  return { indice: Math.max(0, pct((mesures + prix + heures) / 3) - ajustements), mesures: pct(mesures), prix: pct(prix), heures: pct(heures), ajustements: nbAjustements };
}

/** Calcul complet d'une option (ou d'un forfait = options combinées, R18). */
function calculerOption(cat: Catalogue, entree: EntreeEstimation, option: OptionEstimation, mobilisation: boolean, ecartPrix = 0): ResultatOption {
  const P = cat.politique;
  const c = collecter(cat, option.lignes, entree.facteurs);
  const avert = [...c.avertissements];
  const bloq = [...c.bloquants];

  // Tâches (R7 : minimum appliqué une fois, après agrégation).
  const tachesPlan = [...c.taches.values()].map((t) => ({ code: t.tache.code, tache: t.tache, heures: Math.max(t.tache.heuresMinimum * t.facteur, t.heuresBrutes), quantite: t.quantite, facteur: t.facteur }));
  // Ajustements de l'option (éditeur) : prix cible, équipe, jours/coût d'équipement, coût de sous-traitance.
  const ajO: NonNullable<ResultatOption["ajustementsOption"]> = [];
  const motifO = (a: AjustementOption) => a.motif?.trim() || "Ajusté à l'écran";
  const valides = (option.ajustements ?? []).filter((a) => Number.isFinite(a.valeur) && a.valeur >= 0);
  const trouver = (type: AjustementOption["type"], ref: string, champ?: "jours" | "cout") => valides.find((a) => a.type === type && a.ref === ref && (champ === undefined || (a.champ ?? "cout") === champ));
  const ajEquipe = valides.find((a) => a.type === "EQUIPE" && a.valeur >= 1);
  const planCalcule = planifier(tachesPlan, P.heuresParJour, P.tailleEquipeMax);
  const plan = ajEquipe ? planifier(tachesPlan, P.heuresParJour, P.tailleEquipeMax, Math.round(ajEquipe.valeur)) : planCalcule;
  if (ajEquipe && plan.equipe !== planCalcule.equipe) ajO.push({ type: "EQUIPE", ref: "OPTION", nom: "Équipe (personnes)", calcule: planCalcule.equipe, valeur: plan.equipe, motif: motifO(ajEquipe) });
  const joursFactures = Math.ceil(plan.jours);

  // Main-d'œuvre (R9), frais fixes et mobilisation (R10), trajet (R11).
  const mainOeuvre = r2(plan.heuresPersonne * P.tauxHoraireCout);
  const repas = r2(joursFactures * plan.equipe * P.repasParPersonneJour);
  const fraisFixes = r2(plan.jours * P.fraisFixesParJour.reduce((s, f) => s + f.parJour, 0));
  const mob = mobilisation && plan.jours > 0 ? r2(P.mobilisationForfait) : 0;
  let trajet = 0;
  if ((entree.distanceKm ?? 0) > P.rayonInclusKm && plan.jours > 0) {
    const heuresTrajet = ((entree.tempsTrajetMin ?? 0) * 2) / 60;
    trajet = r2(heuresTrajet * plan.equipe * joursFactures * P.tauxHoraireCout + (entree.distanceKm ?? 0) * 2 * joursFactures * P.coutKmCamion);
  }

  // Équipement (R12) : jours où une tâche qui l'exige est active × % de la durée ; + lignes EQUIPEMENT explicites.
  const joursEquip = new Map<string, number>();
  for (const t of tachesPlan) {
    for (const eq of t.tache.equipements) {
      const joursActifs = plan.calendrier.filter((j) => j.taches.some((x) => x.code === t.code)).length;
      joursEquip.set(eq.equipmentTypeId, Math.max(joursEquip.get(eq.equipmentTypeId) ?? 0, Math.ceil(joursActifs * (eq.pourcentageDuree / 100) * 2) / 2));
    }
  }
  for (const [id, j] of c.equipementsLignes) joursEquip.set(id, (joursEquip.get(id) ?? 0) + j);
  const equipement: ResultatOption["equipement"] = [];
  for (const [id, joursCalcules] of joursEquip) {
    const e = cat.equipements[id];
    if (!e) { bloq.push(`Équipement inconnu « ${id} »`); continue; }
    const ajJ = trouver("EQUIPEMENT", id, "jours");
    const ajC = trouver("EQUIPEMENT", id, "cout");
    const jours = ajJ ? ajJ.valeur : joursCalcules;
    if (ajJ) ajO.push({ type: "EQUIPEMENT", ref: id, champ: "jours", nom: `${e.nom} — jours`, calcule: joursCalcules, valeur: jours, motif: motifO(ajJ) });
    // Coût calculé (null = aucun tarif connu).
    let mode: ResultatOption["equipement"][number]["mode"] = "LOCATION";
    let tarifRetenu: string | null = null;
    let coutCalcule: number | null = null;
    if (e.petitOutil) { mode = "PETIT_OUTIL"; coutCalcule = 0; }
    else if (e.possede && e.tauxInterneJour != null) { mode = "POSSEDE"; tarifRetenu = "taux interne"; coutCalcule = r2(Math.ceil(jours) * e.tauxInterneJour); }
    else {
      const loc = meilleureLocation(jours, { jour: e.locationJour, semaine: e.locationSemaine, mois: e.locationMois });
      if (loc) { tarifRetenu = loc.tarif; coutCalcule = r2(loc.cout + (e.transportableParOperatrice ? 0 : e.fraisLivraisonLocation ?? 0)); }
    }
    if (ajC) {
      ajO.push({ type: "EQUIPEMENT", ref: id, champ: "cout", nom: `${e.nom} — coût`, calcule: coutCalcule, valeur: ajC.valeur, motif: motifO(ajC) });
      equipement.push({ equipmentTypeId: id, nom: e.nom, jours, mode, tarifRetenu: "coût entré à la main", cout: r2(ajC.valeur), joursCalcules, coutCalcule, ajuste: true });
      continue;
    }
    if (coutCalcule === null) {
      // Ligne gardée (coût 0) pour pouvoir entrer le coût à la main dans l'éditeur ; le bloquant reste.
      bloq.push(`${e.nom} : aucun tarif (location ni taux interne)`);
      equipement.push({ equipmentTypeId: id, nom: e.nom, jours, mode, tarifRetenu: "aucun tarif", cout: 0, coutCalcule: null, ...(ajJ ? { joursCalcules, ajuste: true } : {}) });
      continue;
    }
    equipement.push({ equipmentTypeId: id, nom: e.nom, jours, mode, tarifRetenu, cout: coutCalcule, ...(ajJ ? { joursCalcules, ajuste: true } : {}) });
  }

  // Matériaux et fournisseurs (R13, R14).
  const besoins = [...c.materiaux.values()].map((m) => ({ ...m, achat: arrondiAchat(m.brute, m.mat.incrementAchat) }));
  const offres = (m: MateriauCatalogue): PrixMateriau[] => {
    const manuel = c.prixManuels.get(m.id);
    if (manuel !== undefined) return [{ vendorId: "MANUEL", vendorNom: "Prix entré à la main", prixUnitaire: manuel, date: entree.maintenant.slice(0, 10), rangSource: 5, source: "MANUEL" }];
    const parVendor = new Map<string, PrixMateriau[]>();
    // Un prix estimé par l'IA ne sert que s'il n'existe AUCUN vrai prix (même plus cher).
    const vrais = m.prix.filter((p) => p.source !== "ESTIME_IA");
    for (const p of vrais.length ? vrais : m.prix) parVendor.set(p.vendorId, [...(parVendor.get(p.vendorId) ?? []), p]);
    return [...parVendor.values()].map(prixRetenu).filter((p): p is PrixMateriau => !!p);
  };
  const tonnes = (m: MateriauCatalogue, q: number) => (/^tonne/i.test(m.unite) ? q : ((m.poidsKgParUnite ?? 0) * q) / 1000);
  const fraisLivraison = (vendorId: string, montant: number, t: number) => {
    const r = cat.livraisons[vendorId];
    if (!r) return { voyages: 0, frais: 0 };
    if (r.gratuitAuDela != null && montant >= r.gratuitAuDela) return { voyages: 1, frais: 0 };
    const voyages = r.capaciteTonnes ? Math.max(1, Math.ceil(t / r.capaciteTonnes - 1e-9)) : 1;
    return { voyages, frais: r2(voyages * r.fraisFixe + t * (r.fraisParTonne ?? 0)) };
  };
  const evaluerScenario = (choix: Map<string, PrixMateriau>) => {
    const parVendor = new Map<string, { montant: number; tonnes: number }>();
    let total = 0;
    for (const b of besoins) {
      const p = choix.get(b.mat.id);
      if (!p) continue;
      const montant = r2(b.achat * p.prixUnitaire);
      total += montant;
      const v = parVendor.get(p.vendorId) ?? { montant: 0, tonnes: 0 };
      v.montant += montant; v.tonnes += tonnes(b.mat, b.achat);
      parVendor.set(p.vendorId, v);
    }
    let livr = 0;
    for (const [vid, v] of parVendor) livr += fraisLivraison(vid, v.montant, v.tonnes).frais;
    return { total: r2(total + livr), parVendor };
  };
  const moinsCher = new Map<string, PrixMateriau>();
  for (const b of besoins) { const o = offres(b.mat).sort((x, y) => x.prixUnitaire - y.prixUnitaire)[0]; if (o) moinsCher.set(b.mat.id, o); }
  const scenarios: { nom: string; choix: Map<string, PrixMateriau> }[] = [{ nom: "le moins cher par matériau", choix: moinsCher }];
  const vendeurs = new Map<string, string>();
  for (const b of besoins) for (const o of offres(b.mat)) if (o.vendorId !== "MANUEL") vendeurs.set(o.vendorId, o.vendorNom);
  for (const [vid, vnom] of vendeurs) {
    const choix = new Map(moinsCher);
    for (const b of besoins) { const o = offres(b.mat).find((x) => x.vendorId === vid); if (o) choix.set(b.mat.id, o); }
    scenarios.push({ nom: `tout chez ${vnom}`, choix });
  }
  const evalues = scenarios.map((s) => ({ ...s, ...evaluerScenario(s.choix) })).sort((a, b) => a.total - b.total || a.nom.localeCompare(b.nom));
  const retenu = evalues[0];
  const alternative = evalues.find((e) => e.total > retenu.total + 0.005) ?? null;
  const materiaux: ResultatOption["materiaux"] = besoins.map((b) => {
    const p = retenu?.choix.get(b.mat.id) ?? null;
    const av: string[] = [];
    if (!p) bloq.push(`${b.mat.nom} : aucun prix (matériau sans prix → verrouillage bloqué)`);
    else {
      const age = ageJours(p.date, entree.maintenant);
      if (age > 180) bloq.push(`${b.mat.nom} : prix de ${age} jours (> 180) — à mettre à jour avant d'envoyer`);
      else if (age > 90) av.push(`prix de ${age} jours — à confirmer`);
      if (p.rangSource === 4) av.push("prix détail public — à confirmer");
      if (p.source === "ESTIME_IA") av.push("prix estimé par l'IA (aucun produit trouvé en magasin)");
    }
    return {
      materialId: b.mat.id, nom: b.mat.nom, categorie: b.mat.categorie, quantiteNette: r4(b.nette), quantiteBrute: r4(b.brute), quantiteAchat: b.achat, unite: b.mat.unite, uniteAchat: b.mat.uniteAchat,
      vendorId: p?.vendorId ?? null, vendorNom: p?.vendorNom ?? null, prixUnitaire: p?.prixUnitaire ?? null, prixDate: p?.date ?? null, rangSource: p?.rangSource ?? null,
      montant: p ? r2(b.achat * p.prixUnitaire) : 0, avertissements: av, ...(c.materiauxAjustes.has(b.mat.id) ? { ajuste: true } : {}),
    };
  });
  const livraisons: ResultatOption["livraisons"] = [];
  if (retenu) for (const [vid, v] of retenu.parVendor) {
    const l = fraisLivraison(vid, v.montant, v.tonnes);
    if (l.frais > 0 || l.voyages > 0) livraisons.push({ vendorId: vid, vendorNom: vendeurs.get(vid) ?? vid, voyages: l.voyages, tonnes: r4(v.tonnes), frais: l.frais });
  }

  // Sous-traitance (R15) : prix validé du sous-traitant (préféré), minimum, markup.
  const sousTraitance: ResultatOption["sousTraitance"] = [...c.sousTraitance.entries()].map(([cle, q]) => {
    const st = cat.sousTraitance[cle];
    const ajC = trouver("SOUS_TRAITANCE", cle);
    const coutCalcule = st ? r2(Math.max(st.minimum ?? 0, q * st.prix)) : null;
    if (ajC) {
      const cout = r2(ajC.valeur);
      ajO.push({ type: "SOUS_TRAITANCE", ref: cle, champ: "cout", nom: `Sous-traitance ${st?.sousTraitantNom ?? cle} — coût`, calcule: coutCalcule, valeur: cout, motif: motifO(ajC) });
      return { cle, sousTraitantId: st?.sousTraitantId ?? null, sousTraitantNom: st?.sousTraitantNom ?? null, quantite: r4(q), unite: st?.unite ?? "", prix: st?.prix ?? null, cout, prixVendu: r2(cout * P.markupSousTraitance), avertissement: st?.avertissement ?? null, coutCalcule, ajuste: true };
    }
    if (!st) { bloq.push(`Sous-traitance « ${cle} » : aucun prix validé (demander un prix au sous-traitant)`); return { cle, sousTraitantId: null, sousTraitantNom: null, quantite: q, unite: "", prix: null, cout: 0, prixVendu: 0, avertissement: null }; }
    const cout = coutCalcule as number;
    if (st.avertissement) avert.push(`${st.sousTraitantNom} (${cle}) : ${st.avertissement}`);
    return { cle, sousTraitantId: st.sousTraitantId, sousTraitantNom: st.sousTraitantNom, quantite: r4(q), unite: st.unite, prix: st.prix, cout, prixVendu: r2(cout * P.markupSousTraitance), avertissement: st.avertissement ?? null };
  });
  // Prix d'un sous-traitant pour CE projet (demande de prix de projet, parcours matériaux lot 4) : « Utiliser ce prix »
  // pose un coût sur une référence « projet:… » quand aucune recette de l'option n'a de ligne de sous-traitance pour ces
  // travaux. Les tâches de l'équipe pour ces travaux restent comptées : avertissement pour les retirer.
  for (const a of valides) {
    if (a.type !== "SOUS_TRAITANCE" || !a.ref.startsWith(PREFIXE_PRIX_PROJET) || c.sousTraitance.has(a.ref)) continue;
    const cout = r2(a.valeur);
    const nom = a.nom?.trim() || a.ref.slice(PREFIXE_PRIX_PROJET.length);
    ajO.push({ type: "SOUS_TRAITANCE", ref: a.ref, champ: "cout", nom: `Sous-traitance ${nom} — coût`, calcule: null, valeur: cout, motif: motifO(a) });
    sousTraitance.push({ cle: a.ref, sousTraitantId: a.sousTraitantId ?? null, sousTraitantNom: nom, quantite: 1, unite: "forfait", prix: cout, cout, prixVendu: r2(cout * P.markupSousTraitance), avertissement: null, coutCalcule: null, ajuste: true });
    avert.push(`Prix du sous-traitant pour ce projet (${nom}) : retirez des lignes les travaux qu'il fera, sinon ils sont comptés deux fois`);
  }
  const forfaits = c.forfaits.map((f) => ({ ...f, quantite: r4(f.quantite), cout: r2(f.quantite * f.montantUnitaire) }));

  // Contingence (R16), prix (R17), taxes (R19).
  const coutMat = r2(materiaux.reduce((s, m) => s + m.montant, 0));
  const coutLivr = r2(livraisons.reduce((s, l) => s + l.frais, 0));
  const coutEq = r2(equipement.reduce((s, e) => s + e.cout, 0));
  const coutST = r2(sousTraitance.reduce((s, x) => s + x.cout, 0));
  const coutForf = r2(forfaits.reduce((s, f) => s + f.cout, 0));
  const pct = entree.contingencePct ?? P.contingenceDefautPct;
  const contingence = r2((pct / 100) * (mainOeuvre + repas + coutMat + coutEq + coutST + coutForf));
  const total = r2(mainOeuvre + repas + fraisFixes + mob + trajet + coutMat + coutLivr + coutEq + coutST + coutForf + contingence);
  const mFF = P.fraisFixesAvecMarkup ? P.markupMainOeuvre : 1;
  const prixMO = P.tauxHoraireVendu != null ? plan.heuresPersonne * P.tauxHoraireVendu + repas * P.markupMainOeuvre : (mainOeuvre + repas) * P.markupMainOeuvre;
  const brut =
    prixMO + (fraisFixes + mob + trajet) * mFF + (coutMat + coutLivr + coutForf) * P.markupMateriaux + coutEq * P.markupEquipement +
    sousTraitance.reduce((s, x) => s + x.prixVendu, 0) + contingence;
  // Ajustements manuels du prix de vente (+/−, motif obligatoire) : appliqués avant l'arrondi et les taxes.
  const brutAjuste = brut + c.ajustementPrix;
  let avantTaxes = brutAjuste > 0 ? Math.ceil(r2(brutAjuste) / P.arrondi - 1e-9) * P.arrondi : 0;
  if (avantTaxes > 0 && avantTaxes < P.prixMinimumProjet) { avert.push(`prix minimum de projet appliqué (${P.prixMinimumProjet} $)`); avantTaxes = P.prixMinimumProjet; }
  avantTaxes = r2(avantTaxes);
  // Prix cible (éditeur) : le prix tapé remplace le prix calculé ; la marge est recalculée (et toujours contrôlée).
  const prixCalcule = avantTaxes;
  const ajCible = valides.find((a) => a.type === "PRIX_CIBLE" && a.valeur > 0);
  if (ajCible) {
    avantTaxes = r2(ajCible.valeur);
    ajO.push({ type: "PRIX_CIBLE", ref: "OPTION", nom: "Prix de vente (avant taxes)", calcule: prixCalcule, valeur: avantTaxes, motif: motifO(ajCible) });
  }
  // Forfait : écarts des prix cibles des options regroupées.
  if (ecartPrix) avantTaxes = r2(Math.max(0, avantTaxes + ecartPrix));
  const tps = r2(avantTaxes * P.tps);
  const tvq = r2(avantTaxes * P.tvq);
  const margeBrutePct = avantTaxes > 0 ? r2(((avantTaxes - total) / avantTaxes) * 100) : 0;
  if (avantTaxes > 0 && margeBrutePct < P.margeBruteMinPct) bloq.push(`marge brute ${margeBrutePct} % sous le minimum de ${P.margeBruteMinPct} %`);
  for (const t of tachesPlan) if (t.tache.tauxSource === "DEPART_A_CALIBRER") { avert.push("certains taux de production sont des valeurs de départ (à calibrer)"); break; }

  const confiance = indiceConfiance(option.lignes, tachesPlan.map((t) => ({ heures: t.heures, source: t.tache.tauxSource })), materiaux.map((m) => ({ montant: m.montant, date: m.prixDate, rang: m.rangSource })), c.ajustements.length + ajO.length, entree.maintenant);
  if (confiance.indice < 70 && option.lignes.length) avert.push(`indice de confiance ${confiance.indice} % : soumission à risque (mesures ${confiance.mesures} %, prix ${confiance.prix} %, taux ${confiance.heures} %) — envisager une contingence plus haute`);

  return {
    numero: option.numero,
    titre: option.titre,
    ...(option.groupeGamme ? { gamme: option.gamme ?? null, groupeGamme: option.groupeGamme } : {}),
    taches: tachesPlan.map((t) => ({
      code: t.code, nom: t.tache.nom, quantite: r4(t.quantite), unite: t.tache.unite, tauxProduction: t.tache.tauxProduction, tauxSource: t.tache.tauxSource, facteur: r4(t.facteur),
      heuresPersonne: r4(t.heures), equipe: Math.min(plan.equipe, t.tache.equipeOptimale), joursIndex: plan.calendrier.filter((j) => j.taches.some((x) => x.code === t.code)).map((j) => j.jour),
      ...(c.tachesAjustees.has(t.code) ? { ajuste: true } : {}),
    })),
    materiaux, livraisons,
    fournisseurs: { retenu: retenu?.nom ?? "—", total: retenu?.total ?? 0, alternative: alternative?.nom ?? null, ecart: alternative ? r2(alternative.total - retenu.total) : null },
    equipement, sousTraitance, forfaits,
    planification: ajEquipe ? { ...plan, equipeCalculee: planCalcule.equipe } : plan,
    couts: { mainOeuvre, repas, fraisFixes, mobilisation: mob, trajet, materiaux: coutMat, livraisons: coutLivr, equipement: coutEq, sousTraitance: coutST, forfaits: coutForf, contingence, total },
    prix: { avantTaxes, tps, tvq, total: r2(avantTaxes + tps + tvq), acompte: r2((avantTaxes + tps + tvq) * (P.acomptePct / 100)), margeBrutePct, ...(ajCible ? { calcule: prixCalcule, cible: avantTaxes } : {}) },
    etapesClient: c.etapes,
    confiance,
    detailLignes: c.detailLignes,
    ...(c.ajustements.length ? { ajustements: c.ajustements } : {}),
    ...(ajO.length ? { ajustementsOption: ajO } : {}),
    avertissements: [...new Set(avert)],
    bloquants: [...new Set(bloq)],
  };
}

/** Estimation complète : chaque option vendue seule (sa mobilisation), puis le forfait des options incluses (R18). */
export function estimer(cat: Catalogue, entree: EntreeEstimation): ResultatEstimation {
  const options = entree.options.map((o) => calculerOption(cat, entree, o, true));
  // Les options d'un groupe de gammes sont des CHOIX (une seule retenue) : jamais dans le forfait.
  const inclus = entree.options.filter((o) => o.inclusDansForfait && !o.groupeGamme);
  let forfait: ResultatEstimation["forfait"] = null;
  if (inclus.length >= 2) {
    // Ajustements d'option reportés au forfait : équipe = la plus grande ; jours/coûts d'équipement et de sous-traitance
    // additionnés par référence ; prix cibles = somme des écarts (cible − calculé) de chaque option.
    const fusion = new Map<string, AjustementOption>();
    for (const a of inclus.flatMap((o) => o.ajustements ?? [])) {
      if (a.type === "PRIX_CIBLE" || !Number.isFinite(a.valeur) || a.valeur < 0) continue;
      const cle = `${a.type}:${a.ref}:${a.champ ?? "cout"}`;
      const deja = fusion.get(cle);
      fusion.set(cle, deja ? { ...deja, valeur: a.type === "EQUIPE" ? Math.max(deja.valeur, a.valeur) : deja.valeur + a.valeur } : { ...a });
    }
    const ecart = r2(options.filter((o) => inclus.some((i) => i.numero === o.numero)).reduce((s, o) => s + (o.prix.cible != null && o.prix.calcule != null ? o.prix.cible - o.prix.calcule : 0), 0));
    const combine = calculerOption(cat, entree, { numero: 0, titre: "Forfait", inclusDansForfait: true, lignes: inclus.flatMap((o) => o.lignes), ajustements: [...fusion.values()] }, true, ecart);
    const prixSepares = r2(options.filter((o) => inclus.some((i) => i.numero === o.numero)).reduce((s, o) => s + o.prix.avantTaxes, 0));
    const prixForfait = Math.min(combine.prix.avantTaxes, prixSepares);
    forfait = {
      options: inclus.map((o) => o.numero), jours: combine.planification.jours, prixSepares, prixForfait, economie: r2(prixSepares - prixForfait),
      tps: r2(prixForfait * cat.politique.tps), tvq: r2(prixForfait * cat.politique.tvq), total: r2(prixForfait + r2(prixForfait * cat.politique.tps) + r2(prixForfait * cat.politique.tvq)),
    };
  }
  const versions: Record<string, number> = {};
  for (const o of entree.options) for (const l of o.lignes) { const a = cat.assemblages[l.assemblyCode]; if (a) versions[a.code] = a.version; }
  return { options, forfait, versions: { assemblies: versions, pricingPolicyId: cat.politique.id, calculeLe: entree.maintenant }, verrouillable: options.every((o) => o.bloquants.length === 0) };
}
