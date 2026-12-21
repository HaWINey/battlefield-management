/**
 * Module 16 — plan de démarrage d'un projet tiré de l'estimation signée. Code PUR (testé) : aucune base, aucune
 * horloge. Tout est en jours « AAAA-MM-JJ » et en jours ouvrables (lib/projects/calendrier.ts).
 *
 * R4 tâches (une par tâche type, étapes client pour les tâches génériques, une par sous-traitant, deux jalons),
 * R5 liste d'achat (quantités d'achat regroupées par matériau), R6 équipement, R7 tâches administratives.
 * Les options retenues s'enchaînent dans l'ordre. Chaque élément porte une `sourceRef` stable : la régénération
 * (R12) retrouve les lignes par cette clé.
 */
import type { ResultatOption } from "@/lib/estimate/types";
import type { Calendrier, Jour } from "./calendrier";

export type Ancrage = "SIGNATURE" | "DEBUT" | "FIN";

export interface ItemGabarit {
  titre: string;
  description?: string;
  type: "TODO" | "JALON";
  ancrage: Ancrage;
  decalageJoursOuvrables: number;
  assigneRole?: string;
  /** Ex. « typeSoumission == 'EXTERIEUR' », « aLocation », « aSousTraitance && !aLivraison ». */
  condition?: string;
}

export interface ContextePlan {
  /** Options retenues, dans l'ordre. */
  options: ResultatOption[];
  /** Étapes « Travaux inclus » écrites à la main, par numéro d'option (null = celles des recettes). */
  etapesPerso?: Record<number, string[] | null>;
  typeSoumission: string | null;
  /** Catalogue des tâches types : nom, prérequis, équipements exigés (ids). */
  catalogueTaches: Record<string, { nom: string; prerequisCodes: string[]; equipements?: string[] }>;
  /** Délai de livraison par fournisseur (jours ouvrables). */
  delaiLivraison: Record<string, number | null | undefined>;
  /** Loueur d'un type d'équipement. */
  loueurs?: Record<string, { vendorId: string | null; nom: string | null }>;
  /** Position d'une clé de sous-traitance dans l'option, de 0 (début) à 1 (fin). Défaut : début. */
  positionSousTraitance?: Record<string, number>;
  dateSignature: Jour;
  dateDebut: Jour;
  dateDebutStatut: "A_CONFIRMER" | "CONFIRMEE";
  margeAchatJoursOuvrables: number;
  gabarit: ItemGabarit[];
  /** Montant du dépôt (déjà formaté pour le titre) ; null = aucun dépôt à suivre. */
  acompteTexte: string | null;
  /** Soumission sans estimation V2 : étapes et durées de repli. */
  repli?: { titre: string; jours: number }[];
}

export interface TachePlan {
  sourceRef: string;
  origine: "AUTO_ESTIMATION" | "GABARIT";
  nom: string;
  libelleClient: string | null;
  visibleClient: boolean;
  debut: Jour;
  fin: Jour;
  dureeJours: number;
  isMilestone: boolean;
  option: number;
  workTaskCode: string | null;
  heures: number | null;
  quantite: number | null;
  unite: string | null;
  sousTraitantId: string | null;
}

export interface AchatPlan {
  sourceRef: string;
  materialId: string;
  description: string;
  quantite: number;
  unite: string;
  vendorId: string | null;
  vendorNom: string | null;
  prixUnitaire: number | null;
  prixDate: string | null;
  montant: number;
  dateRequise: Jour;
  dateCommandeAuPlusTard: Jour;
  mode: "LIVRAISON" | "RAMASSAGE";
  /** sourceRef de la première tâche qui l'utilise. */
  tacheRef: string | null;
}

export interface EquipementPlan {
  sourceRef: string;
  equipmentTypeId: string;
  description: string;
  debut: Jour;
  fin: Jour;
  mode: "POSSEDE" | "LOCATION" | "PETIT_OUTIL";
  statut: "A_RESERVER" | "RESERVE";
  loueurVendorId: string | null;
  loueurNom: string | null;
  cout: number;
}

export interface TodoPlan {
  sourceRef: string;
  origine: "AUTO_ESTIMATION" | "GABARIT";
  titre: string;
  description: string | null;
  echeance: Jour;
  ancrage: Ancrage;
  decalageJoursOuvrables: number;
  priorite: "NORMALE" | "HAUTE";
}

export interface PlanDemarrage {
  dateDebut: Jour;
  dateFin: Jour;
  /** Durée du chantier en jours ouvrables (travail + attente). */
  joursOuvrables: number;
  taches: TachePlan[];
  dependances: { de: string; vers: string }[];
  achats: AchatPlan[];
  equipements: EquipementPlan[];
  todos: TodoPlan[];
  /** Étapes montrées au client, dans l'ordre (sans heures, coûts ni fournisseurs). */
  deroulement: { libelle: string; debut: Jour; fin: Jour }[];
  avertissements: string[];
}

const r2 = (x: number) => Math.round(x * 100) / 100;
const r4 = (x: number) => Math.round(x * 10000) / 10000;
const GENERIQUES = new Set(["TEMPS_HEURE"]);
const ETAPE_VIDE = /^travaux selon la description/i;

/** Condition d'un item de gabarit : `a == 'x'`, `a != 'x'`, `a`, `!a`, reliés par && et ||. Inconnu = faux. */
export function evaluerCondition(condition: string | undefined | null, vars: Record<string, string | boolean | null>): boolean {
  const c = (condition ?? "").trim();
  if (!c) return true;
  const terme = (t: string): boolean => {
    const x = t.trim();
    const m = /^([A-Za-z_]\w*)\s*(==|!=)\s*['"]([^'"]*)['"]$/.exec(x);
    if (m) return m[1] in vars ? (String(vars[m[1]] ?? "") === m[3]) === (m[2] === "==") : false;
    const b = /^(!?)\s*([A-Za-z_]\w*)$/.exec(x);
    if (b) return b[2] in vars ? !!vars[b[2]] !== (b[1] === "!") : false;
    return false;
  };
  return c.split("||").some((ou) => ou.split("&&").every(terme));
}

/** Étapes client d'une option (perso d'abord), sans le texte de remplissage. */
function etapesDe(o: ResultatOption, perso?: string[] | null): string[] {
  const l = (perso?.length ? perso : o.etapesClient ?? []).map((e) => e.trim()).filter(Boolean);
  return l.length === 1 && ETAPE_VIDE.test(l[0]) ? [] : l;
}

/** Répartit `n` étapes sur `jours` (numéros de jours du calendrier, triés) : [premier, dernier] par étape. */
function repartir(jours: number[], n: number): [number, number][] {
  const d = jours.length;
  return Array.from({ length: n }, (_, i) => {
    const a = Math.min(d - 1, Math.floor((i * d) / n));
    const b = Math.max(a, Math.min(d - 1, Math.ceil(((i + 1) * d) / n) - 1));
    return [jours[a], jours[b]] as [number, number];
  });
}

export function construirePlan(ctx: ContextePlan, cal: Calendrier): PlanDemarrage {
  const debut = cal.prochain(ctx.dateDebut);
  const jourN = (k: number) => cal.jourN(debut, k);
  const avertissements: string[] = [];
  const taches: TachePlan[] = [];
  const dependances: { de: string; vers: string }[] = [];
  const plusieurs = ctx.options.length > 1;
  const suffixe = (o: ResultatOption) => (plusieurs && o.numero > 0 ? ` (option ${o.numero})` : "");
  /** tâche (sourceRef) → jours du calendrier global où elle est active */
  const joursDe = new Map<string, number[]>();
  const achats = new Map<string, AchatPlan & { jourRequis: number }>();
  const equipements = new Map<string, EquipementPlan & { j0: number; j1: number }>();
  const sousTraites: { ref: string; nom: string; jour: number }[] = [];

  const ajouter = (t: Omit<TachePlan, "debut" | "fin" | "dureeJours" | "origine" | "isMilestone" | "visibleClient">, j0: number, j1: number) => {
    taches.push({ ...t, origine: "AUTO_ESTIMATION", isMilestone: false, visibleClient: true, debut: jourN(j0), fin: jourN(j1), dureeJours: j1 - j0 + 1 });
    joursDe.set(t.sourceRef, Array.from({ length: j1 - j0 + 1 }, (_, i) => j0 + i));
  };

  let decalage = 0; // jours ouvrables déjà occupés par les options précédentes
  for (const o of ctx.options) {
    const etapes = etapesDe(o, ctx.etapesPerso?.[o.numero]);
    const cale = o.planification?.calendrier ?? [];
    let longueur = cale.length;
    const refsOption: string[] = [];
    const planifiees = (o.taches ?? []).filter((t) => t.joursIndex?.length);

    for (const t of planifiees) {
      const jours = [...t.joursIndex].sort((a, b) => a - b).map((j) => j + decalage);
      const cat = ctx.catalogueTaches[t.code];
      const generique = GENERIQUES.has(t.code) || !cat;
      // Une seule tâche générique dans l'option : sinon chaque tâche hors catalogue répéterait les mêmes étapes.
      const seuleGenerique = planifiees.filter((x) => GENERIQUES.has(x.code) || !ctx.catalogueTaches[x.code]).length === 1;
      if (generique && seuleGenerique && etapes.length > 1) {
        // Tâche générique : une tâche par étape client, heures au prorata (au moins une demi-journée chacune).
        const heures = Math.max(4, r2(t.heuresPersonne / etapes.length));
        repartir(jours, etapes.length).forEach(([a, b], i) => {
          const ref = `${o.numero}:${t.code}#${i + 1}`;
          ajouter({ sourceRef: ref, nom: `${etapes[i]}${suffixe(o)}`.slice(0, 120), libelleClient: etapes[i], option: o.numero, workTaskCode: t.code, heures, quantite: null, unite: null, sousTraitantId: null }, a, b);
          if (i > 0) dependances.push({ de: `${o.numero}:${t.code}#${i}`, vers: ref });
          refsOption.push(ref);
        });
        continue;
      }
      const nom = generique ? (seuleGenerique ? etapes[0] ?? o.titre ?? t.nom : t.nom) : cat.nom;
      const ref = `${o.numero}:${t.code}`;
      ajouter({ sourceRef: ref, nom: `${nom}${suffixe(o)}`.slice(0, 120), libelleClient: generique ? nom : null, option: o.numero, workTaskCode: t.code, heures: r2(t.heuresPersonne), quantite: generique ? null : r4(t.quantite), unite: generique ? null : t.unite, sousTraitantId: null }, jours[0], jours[jours.length - 1]);
      refsOption.push(ref);
    }
    // Dépendances fin → début selon les prérequis des tâches types (dans la même option).
    for (const t of planifiees) for (const p of ctx.catalogueTaches[t.code]?.prerequisCodes ?? []) {
      if (planifiees.some((x) => x.code === p) && joursDe.has(`${o.numero}:${p}`) && joursDe.has(`${o.numero}:${t.code}`)) dependances.push({ de: `${o.numero}:${p}`, vers: `${o.numero}:${t.code}` });
    }

    // Forfait sans tâche type : les étapes client deviennent les tâches (une demi-journée au moins chacune).
    if (!planifiees.length && !(o.sousTraitance ?? []).length) {
      const noms = etapes.length ? etapes : [o.titre || "Travaux"];
      longueur = Math.max(longueur, o.planification?.jours ?? 0, Math.ceil(noms.length / 2), 1);
      const jours = Array.from({ length: longueur }, (_, i) => decalage + i + 1);
      repartir(jours, noms.length).forEach(([a, b], i) => {
        const ref = `${o.numero}:ETAPE#${i + 1}`;
        ajouter({ sourceRef: ref, nom: `${noms[i]}${suffixe(o)}`.slice(0, 120), libelleClient: noms[i], option: o.numero, workTaskCode: null, heures: null, quantite: null, unite: null, sousTraitantId: null }, a, b);
        if (i > 0) dependances.push({ de: `${o.numero}:ETAPE#${i}`, vers: ref });
        refsOption.push(ref);
      });
    }

    // Sous-traitance : une tâche d'une journée par sous-traitant, placée dans l'option (début par défaut).
    const parST = new Map<string, { id: string | null; nom: string; cles: string[]; pos: number }>();
    for (const s of o.sousTraitance ?? []) {
      const k = s.sousTraitantId ?? s.sousTraitantNom ?? s.cle;
      const e = parST.get(k) ?? { id: s.sousTraitantId, nom: s.sousTraitantNom ?? "", cles: [], pos: 1 };
      e.cles.push(s.cle);
      e.pos = Math.min(e.pos, ctx.positionSousTraitance?.[s.cle] ?? 0);
      parST.set(k, e);
    }
    let rang = 0;
    for (const [k, s] of parST) {
      // Option entièrement sous-traitée : les sous-traitants se suivent, un jour chacun.
      const j = planifiees.length ? decalage + 1 + Math.round(s.pos * Math.max(0, longueur - 1)) : decalage + 1 + rang;
      if (!planifiees.length) longueur = Math.max(longueur, rang + 1);
      rang++;
      const ref = `${o.numero}:ST:${k}`;
      ajouter({ sourceRef: ref, nom: `Sous-traitance — ${s.nom || "à choisir"}${suffixe(o)}`.slice(0, 120), libelleClient: "Travaux spécialisés", option: o.numero, workTaskCode: null, heures: null, quantite: null, unite: null, sousTraitantId: s.id }, j, j);
      sousTraites.push({ ref, nom: s.nom, jour: j });
      refsOption.push(ref);
    }
    longueur = Math.max(longueur, 1);

    // R5 — matériaux : date requise = début de la première tâche qui l'utilise (sinon début de l'option).
    const livres = new Set((o.livraisons ?? []).map((l) => l.vendorId));
    for (const m of o.materiaux ?? []) {
      if (!(m.quantiteAchat > 0)) continue;
      const codes = (o.detailLignes ?? []).filter((l) => l.materiaux.some((x) => x.ref === m.materialId)).flatMap((l) => l.taches.map((t) => t.code));
      let jourRequis = decalage + 1;
      let tacheRef: string | null = refsOption[0] ?? null;
      const candidats = refsOption.filter((r) => codes.some((c) => r === `${o.numero}:${c}` || r.startsWith(`${o.numero}:${c}#`)));
      if (candidats.length) {
        tacheRef = candidats.reduce((a, b) => ((joursDe.get(a)?.[0] ?? 1e9) <= (joursDe.get(b)?.[0] ?? 1e9) ? a : b));
        jourRequis = joursDe.get(tacheRef)?.[0] ?? jourRequis;
      }
      const k = `mat:${m.materialId}`;
      const e = achats.get(k);
      if (e) {
        // Même matériau dans plusieurs options : une seule ligne, quantités additionnées, date la plus tôt.
        e.quantite = r4(e.quantite + m.quantiteAchat);
        e.montant = r2(e.montant + (m.montant ?? 0));
        if (jourRequis < e.jourRequis) { e.jourRequis = jourRequis; e.tacheRef = tacheRef; }
        if (!e.vendorId && m.vendorId) { e.vendorId = m.vendorId; e.vendorNom = m.vendorNom; }
        if (m.vendorId && livres.has(m.vendorId)) e.mode = "LIVRAISON";
      } else {
        achats.set(k, {
          sourceRef: k, materialId: m.materialId, description: m.nom, quantite: r4(m.quantiteAchat), unite: m.unite, vendorId: m.vendorId, vendorNom: m.vendorNom,
          prixUnitaire: m.prixUnitaire, prixDate: m.prixDate, montant: r2(m.montant ?? 0), mode: m.vendorId && livres.has(m.vendorId) ? "LIVRAISON" : "RAMASSAGE",
          tacheRef, jourRequis, dateRequise: "", dateCommandeAuPlusTard: "",
        });
      }
    }

    // R6 — équipement : jours où les tâches qui l'exigent sont actives (sinon toute l'option).
    for (const e of o.equipement ?? []) {
      const jours = planifiees.filter((t) => ctx.catalogueTaches[t.code]?.equipements?.includes(e.equipmentTypeId)).flatMap((t) => t.joursIndex.map((j) => j + decalage));
      const j0 = jours.length ? Math.min(...jours) : decalage + 1;
      const j1 = jours.length ? Math.max(...jours) : decalage + longueur;
      const k = `eq:${e.equipmentTypeId}`;
      const x = equipements.get(k);
      if (x) { x.j0 = Math.min(x.j0, j0); x.j1 = Math.max(x.j1, j1); x.cout = r2(x.cout + (e.cout ?? 0)); if (e.mode === "LOCATION") { x.mode = "LOCATION"; x.statut = "A_RESERVER"; } }
      else {
        const loueur = ctx.loueurs?.[e.equipmentTypeId];
        equipements.set(k, { sourceRef: k, equipmentTypeId: e.equipmentTypeId, description: e.nom, mode: e.mode, statut: e.mode === "LOCATION" ? "A_RESERVER" : "RESERVE", loueurVendorId: e.mode === "LOCATION" ? loueur?.vendorId ?? null : null, loueurNom: e.mode === "LOCATION" ? loueur?.nom ?? null : null, cout: r2(e.cout ?? 0), j0, j1, debut: "", fin: "" });
      }
    }
    decalage += longueur;
  }

  // Soumission sans estimation : étapes de repli enchaînées.
  if (!ctx.options.length) for (const [i, e] of (ctx.repli ?? []).entries()) {
    const n = Math.max(1, Math.ceil(e.jours));
    const ref = `0:REPLI#${i + 1}`;
    ajouter({ sourceRef: ref, nom: e.titre.slice(0, 120), libelleClient: e.titre, option: 0, workTaskCode: null, heures: null, quantite: null, unite: null, sousTraitantId: null }, decalage + 1, decalage + n);
    if (i > 0) dependances.push({ de: `0:REPLI#${i}`, vers: ref });
    decalage += n;
  }

  const total = Math.max(1, decalage);
  const dateFin = jourN(total);
  if (!taches.length) avertissements.push("Aucune tâche tirée de la soumission : seuls les jalons de début et de fin sont créés.");

  const jalon = (sourceRef: string, nom: string, j: Jour, origine: TachePlan["origine"] = "AUTO_ESTIMATION", visible = true): TachePlan =>
    ({ sourceRef, origine, nom, libelleClient: null, visibleClient: visible, debut: j, fin: j, dureeJours: 0, isMilestone: true, option: 0, workTaskCode: null, heures: null, quantite: null, unite: null, sousTraitantId: null });
  const toutes: TachePlan[] = [jalon("jalon:debut", "Début des travaux", debut), ...taches, jalon("jalon:fin", "Fin des travaux / remise au client", dateFin)];

  // Liste d'achat : dates réelles.
  const marge = Math.max(0, Math.trunc(ctx.margeAchatJoursOuvrables));
  const listeAchats: AchatPlan[] = [...achats.values()].map(({ jourRequis, ...a }) => {
    const dateRequise = jourN(jourRequis);
    const delai = a.mode === "LIVRAISON" && a.vendorId ? Math.max(0, Math.trunc(ctx.delaiLivraison[a.vendorId] ?? 0)) : 0;
    return { ...a, dateRequise, dateCommandeAuPlusTard: cal.decaler(dateRequise, -(delai + marge)) };
  });
  const listeEquipements: EquipementPlan[] = [...equipements.values()].map(({ j0, j1, ...e }) => ({ ...e, debut: jourN(j0), fin: jourN(j1) }));

  // R7 — tâches administratives. L'échéance est gardée comme un décalage par rapport à l'ancrage (R13).
  const todos: TodoPlan[] = [];
  const signature = ctx.dateSignature;
  const base = (a: Ancrage) => (a === "SIGNATURE" ? cal.prochain(signature) : a === "DEBUT" ? debut : dateFin);
  /** Jamais d'échéance avant la signature (début rapproché : « 3 jours avant le début » serait déjà passé). */
  const auPlusTot = (j: Jour): Jour => (j < signature ? cal.prochain(signature) : j);
  const parAncrage = (sourceRef: string, titre: string, ancrage: Ancrage, decalageJ: number, o: Partial<TodoPlan> = {}) =>
    todos.push({ sourceRef, origine: "AUTO_ESTIMATION", titre: titre.slice(0, 200), description: null, priorite: "NORMALE", ancrage, decalageJoursOuvrables: decalageJ, echeance: auPlusTot(cal.decaler(base(ancrage), decalageJ)), ...o });
  /** Échéance calculée (commande, ramassage…) : ancrée sur le début, jamais avant la signature. */
  const avantDebut = (sourceRef: string, titre: string, echeance: Jour, o: Partial<TodoPlan> = {}) => {
    let j = cal.precedent(echeance);
    if (j < signature) j = cal.prochain(signature);
    todos.push({ sourceRef, origine: "AUTO_ESTIMATION", titre: titre.slice(0, 200), description: null, priorite: "NORMALE", ancrage: "DEBUT", decalageJoursOuvrables: cal.ecart(debut, j), echeance: j, ...o });
  };

  if (ctx.dateDebutStatut === "A_CONFIRMER") parAncrage("todo:confirmer-date", "Confirmer la date de début avec le client", "SIGNATURE", 1, { priorite: "HAUTE" });
  if (ctx.acompteTexte) parAncrage("todo:depot", `Dépôt de ${ctx.acompteTexte} à recevoir`, "SIGNATURE", 3, { priorite: "HAUTE" });

  const parFournisseur = new Map<string, { nom: string; mode: AchatPlan["mode"]; date: Jour; lignes: string[] }>();
  for (const a of listeAchats) {
    if (!a.vendorId) continue;
    const k = `${a.mode}:${a.vendorId}`;
    const date = a.mode === "LIVRAISON" ? a.dateCommandeAuPlusTard : cal.decaler(a.dateRequise, -1);
    const e = parFournisseur.get(k) ?? { nom: a.vendorNom ?? "fournisseur", mode: a.mode, date, lignes: [] };
    if (date < e.date) e.date = date;
    e.lignes.push(`• ${a.description} : ${a.quantite} ${a.unite}`);
    parFournisseur.set(k, e);
  }
  for (const [k, f] of parFournisseur) {
    const vendorId = k.slice(k.indexOf(":") + 1);
    if (f.mode === "LIVRAISON") avantDebut(`todo:commander:${vendorId}`, `Commander chez ${f.nom}`, f.date, { description: f.lignes.join("\n") });
    else avantDebut(`todo:ramasser:${vendorId}`, `Aller chercher chez ${f.nom}`, f.date, { description: f.lignes.join("\n") });
  }
  const sansFournisseur = listeAchats.filter((a) => !a.vendorId);
  if (sansFournisseur.length) avertissements.push(`${sansFournisseur.length} matériau(x) sans fournisseur retenu : à attribuer dans la liste d'achat.`);

  const fmt = (j: Jour) => new Date(`${j}T12:00:00Z`).toLocaleDateString("fr-CA", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  for (const s of sousTraites) avantDebut(`todo:confirmer-st:${s.ref}`, s.nom ? `Confirmer ${s.nom} pour le ${fmt(jourN(s.jour))}` : `Choisir et confirmer le sous-traitant pour le ${fmt(jourN(s.jour))}`, cal.decaler(jourN(s.jour), -10));
  for (const e of listeEquipements) if (e.mode === "LOCATION") avantDebut(`todo:reserver:${e.equipmentTypeId}`, `Réserver ${e.description}${e.loueurNom ? ` chez ${e.loueurNom}` : ""}`, cal.decaler(e.debut, -5));

  const vars = {
    typeSoumission: ctx.typeSoumission,
    aLocation: listeEquipements.some((e) => e.mode === "LOCATION"),
    aSousTraitance: sousTraites.length > 0,
    aLivraison: listeAchats.some((a) => a.mode === "LIVRAISON"),
    aMateriaux: listeAchats.length > 0,
    dateAConfirmer: ctx.dateDebutStatut === "A_CONFIRMER",
  };
  ctx.gabarit.forEach((it, i) => {
    if (!it?.titre || !evaluerCondition(it.condition, vars)) return;
    const d = Math.trunc(Number(it.decalageJoursOuvrables) || 0);
    const ancrage: Ancrage = it.ancrage === "SIGNATURE" || it.ancrage === "FIN" ? it.ancrage : "DEBUT";
    const ref = `gabarit:${i}:${it.titre.toLowerCase().replace(/[^a-z0-9àâçéèêëîïôûùüÿœ]+/gi, "-").slice(0, 40)}`;
    if (it.type === "JALON") toutes.push(jalon(ref, it.titre.slice(0, 120), cal.decaler(base(ancrage), d), "GABARIT", false));
    else parAncrage(ref, it.titre, ancrage, d, { origine: "GABARIT", description: it.description ?? null });
  });

  const deroulement = taches.filter((t) => t.visibleClient).map((t) => ({ libelle: t.libelleClient ?? t.nom.replace(/ \(option \d+\)$/, ""), debut: t.debut, fin: t.fin }));
  const vues = new Set<string>();
  const uniques = dependances.filter((x) => x.de !== x.vers && !vues.has(`${x.de}>${x.vers}`) && !!vues.add(`${x.de}>${x.vers}`));
  return { dateDebut: debut, dateFin, joursOuvrables: total, taches: toutes, dependances: uniques, achats: listeAchats, equipements: listeEquipements, todos, deroulement, avertissements };
}
