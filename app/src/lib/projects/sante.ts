/**
 * SANTÉ de chaque projet actif (lot 5.1) : vert / jaune / rouge et pourquoi, DÉDUITE des données (état du tableau des
 * projets, suivi du coût, heures pointées) ; et PRÉVISION DE FIN (lot 5.2) d'après le rythme réel des heures pointées.
 *
 *  - rouge : fin prévue dépassée ; coût prévu dépassé ; dépôt en retard de plus de 3 jours ; heures pointées au-delà des
 *    heures prévues de plus de 15 % ;
 *  - jaune : achat ou tâche en retard ; ça coûte plus vite que ça avance ; date de début à confirmer à moins de 5 jours du
 *    début ; dépôt en retard (3 jours ou moins) ; coût final projeté au-delà du coût prévu de plus de 10 % ;
 *  - sinon vert.
 *
 * Les raisons ne contiennent JAMAIS de montant (pourcentages, heures et jours seulement) : elles partent telles quelles
 * dans les textos à l'admin (lib/projects/sante-taches.ts). `santeProjet`, `prevoirFin`, `nouvellesAlertes`, `texteAlerte` et
 * `texteResumeHebdo` sont PURES (sante.test.ts) ; `santesProjets` charge le tout.
 */
import { prismaOrg } from "@/lib/organisation/db";
import { textoSansMontant } from "@/lib/courriel/transactionnels";
import { Calendrier, jourQuebec, plusJours, versDate, versJour, type Jour } from "./calendrier";
import { jourEcheance } from "@/lib/jour-echeance";
import { lireSante, type SuiviCouts } from "./suivi-couts";
import { suivisCoutsProjets } from "./sante-liste";
import { ignorerErreur } from "@/lib/journal";
import { etatsProjets, type Etape, type LigneTableau } from "./tableau";

export type NiveauSante = "vert" | "jaune" | "rouge";
export type CodeRaison =
  | "FIN_DEPASSEE" | "COUT_DEPASSE" | "DEPOT_EN_RETARD" | "HEURES_DEPASSEES"
  | "ACHATS_EN_RETARD" | "TACHES_EN_RETARD" | "COUT_RYTHME" | "DATE_A_CONFIRMER" | "DEPOT_ATTENDU" | "PROJECTION_DEPASSE";

export interface RaisonSante {
  /** Stable (sert à ne jamais alerter deux fois pour la même raison) ; le texte, lui, suit les chiffres du jour. */
  code: CodeRaison;
  niveau: "jaune" | "rouge";
  texte: string;
}

export interface SanteProjet {
  niveau: NiveauSante;
  /** Textes, les rouges d'abord. */
  raisons: string[];
  details: RaisonSante[];
}

export interface EntreeSante {
  status: string;
  dateDebut: Jour | null;
  dateFin: Jour | null;
  /** Dépôt dû et pas encore reçu : date limite (null = pas de dépôt attendu). */
  depotLimite: Jour | null;
  dateAConfirmer: boolean;
  achatsEnRetard: number;
  tachesEnRetard: number;
  /** Suivi du coût (null = inconnu). Coût réel À POSTES ÉGAUX avec le coût prévu (budget interne partiel : postes budgétés seulement). */
  coutReel: number | null;
  coutPrevu: number | null;
  avancee: number | null;
  heuresPointees: number;
  heuresPrevues: number | null;
}

const jours = (a: Jour, b: Jour) => Math.round((versDate(b).getTime() - versDate(a).getTime()) / 86_400_000);
const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;
const h1 = (v: number) => (Math.round(v * 10) / 10).toLocaleString("fr-CA");

/** Fonction PURE. `aujourdhui` : jour de Québec. */
export function santeProjet(e: EntreeSante, aujourdhui: Jour): SanteProjet {
  const details: RaisonSante[] = [];
  const rouge = (code: CodeRaison, texte: string) => details.push({ code, niveau: "rouge", texte });
  const jaune = (code: CodeRaison, texte: string) => details.push({ code, niveau: "jaune", texte });
  const actif = e.status !== "TERMINE" && e.status !== "ANNULE";
  if (!actif) return { niveau: "vert", raisons: [], details: [] };

  if (e.dateFin && e.dateFin < aujourdhui) rouge("FIN_DEPASSEE", `fin prévue dépassée de ${pluriel(jours(e.dateFin, aujourdhui), "jour")}`);

  const couts = e.coutReel != null ? lireSante(e.coutReel, e.coutPrevu, e.avancee, null) : null;
  const depasse = e.coutReel != null && !!e.coutPrevu && e.coutPrevu > 0 && e.coutReel > e.coutPrevu;
  if (depasse) rouge("COUT_DEPASSE", `coût prévu dépassé de ${Math.round(((e.coutReel! - e.coutPrevu!) / e.coutPrevu!) * 100)} %`);

  if (e.depotLimite && e.depotLimite < aujourdhui) {
    const n = jours(e.depotLimite, aujourdhui);
    if (n > 3) rouge("DEPOT_EN_RETARD", `dépôt non reçu, en retard de ${pluriel(n, "jour")}`);
    else jaune("DEPOT_ATTENDU", `dépôt non reçu, en retard de ${pluriel(n, "jour")}`);
  }

  if (e.heuresPrevues && e.heuresPrevues > 0 && e.heuresPointees > e.heuresPrevues * 1.15) {
    rouge("HEURES_DEPASSEES", `heures dépassées de ${Math.round(((e.heuresPointees - e.heuresPrevues) / e.heuresPrevues) * 100)} % (${h1(e.heuresPointees)} h pointées pour ${h1(e.heuresPrevues)} h prévues)`);
  }

  if (e.achatsEnRetard > 0) jaune("ACHATS_EN_RETARD", `${pluriel(e.achatsEnRetard, "achat")} à commander en retard`);
  if (e.tachesEnRetard > 0) jaune("TACHES_EN_RETARD", `${pluriel(e.tachesEnRetard, "tâche")} en retard`);
  // Même règle que l'alerte du suivi du coût (dès 15 % d'avancée, dépensé > avancée + 10 points).
  const rythme = !depasse && !!couts?.alerte && couts.consommePct != null;
  if (rythme) jaune("COUT_RYTHME", `${couts!.consommePct} % du coût prévu dépensé pour ${e.avancee} % d'avancée`);
  if (e.dateAConfirmer && e.dateDebut && jours(aujourdhui, e.dateDebut) < 5) {
    const n = jours(aujourdhui, e.dateDebut);
    jaune("DATE_A_CONFIRMER", `date de début à confirmer (${n > 1 ? `début dans ${n} jours` : n === 1 ? "début demain" : n === 0 ? "début aujourd'hui" : "début prévu déjà passé"})`);
  }
  // Projection : déjà dite par « ça coûte plus vite que ça avance » quand celle-ci sort.
  if (!depasse && !rythme && couts?.projection != null && e.coutPrevu && couts.projection > e.coutPrevu * 1.1) {
    jaune("PROJECTION_DEPASSE", `coût final projeté ${Math.round(((couts.projection - e.coutPrevu) / e.coutPrevu) * 100)} % au-dessus du coût prévu`);
  }

  details.sort((a, b) => (a.niveau === b.niveau ? 0 : a.niveau === "rouge" ? -1 : 1));
  const niveau: NiveauSante = details.some((d) => d.niveau === "rouge") ? "rouge" : details.length ? "jaune" : "vert";
  return { niveau, raisons: details.map((d) => d.texte), details };
}

// ── Prévision de fin (lot 5.2) ───────────────────────────────────────────────

export interface PrevisionFin {
  /** Fin probable (jour ouvrable). */
  finProbable: Jour;
  /** Écart en jours ouvrables avec la fin prévue (positif = en retard ; null sans fin prévue). */
  ecartJours: number | null;
  /** Heures pointées par jour travaillé (moyenne). */
  rythme: number;
  heuresRestantes: number;
  joursRestants: number;
  joursTravailles: number;
}

/**
 * Fonction PURE. Heures restantes = heures prévues × (1 − avancée) ; au rythme moyen des jours travaillés, combien de
 * jours ouvrables encore, à partir d'aujourd'hui (de demain si on a déjà pointé aujourd'hui). null : moins de 2 jours
 * pointés ou pas d'heures prévues.
 */
export function prevoirFin(
  p: { heuresParJour: { jour: Jour; heures: number }[]; heuresPrevues: number | null; avancee: number; finPrevue: Jour | null },
  aujourdhui: Jour,
  cal: Calendrier,
): PrevisionFin | null {
  const travailles = p.heuresParJour.filter((x) => x.heures > 0);
  const parJour = new Map<Jour, number>();
  for (const x of travailles) parJour.set(x.jour, (parJour.get(x.jour) ?? 0) + x.heures);
  if (parJour.size < 2 || !p.heuresPrevues || p.heuresPrevues <= 0) return null;
  const total = [...parJour.values()].reduce((s, v) => s + v, 0);
  const rythme = total / parJour.size;
  const avancee = Math.max(0, Math.min(100, p.avancee));
  const heuresRestantes = Math.max(0, p.heuresPrevues * (1 - avancee / 100));
  const joursRestants = heuresRestantes > 0 ? Math.ceil(heuresRestantes / rythme - 1e-9) : 0;
  const dernier = [...parJour.keys()].sort().pop()!;
  let finProbable: Jour;
  if (joursRestants === 0) finProbable = cal.precedent(dernier > aujourdhui ? aujourdhui : dernier);
  else finProbable = cal.jourN(dernier >= aujourdhui ? plusJours(aujourdhui, 1) : aujourdhui, joursRestants);
  const ecartJours = p.finPrevue ? cal.ecart(cal.precedent(p.finPrevue), finProbable) : null;
  return { finProbable, ecartJours, rythme: Math.round(rythme * 10) / 10, heuresRestantes: Math.round(heuresRestantes * 10) / 10, joursRestants, joursTravailles: parJour.size };
}

// ── Alertes et résumé (textos à l'admin) ─────────────────────────────────────────

/** Dernier état connu d'un projet (réglage `projets:sante:<projectId>`). */
export interface EtatConnu {
  niveau: NiveauSante;
  /** Codes rouges du dernier passage. */
  rouges: CodeRaison[];
  /** Codes rouges déjà alertés (ne fait que grandir : jamais deux fois la même alerte pour la même raison). */
  alertees: CodeRaison[];
  le: Jour;
}

export function lireEtatConnu(v: string | null): EtatConnu | null {
  if (!v) return null;
  try {
    const o = JSON.parse(v) as Partial<EtatConnu>;
    return { niveau: o.niveau ?? "vert", rouges: Array.isArray(o.rouges) ? o.rouges : [], alertees: Array.isArray(o.alertees) ? o.alertees : [], le: o.le ?? "" };
  } catch {
    return null;
  }
}

/** Fonction PURE : raisons rouges à alerter (passage au rouge ou nouvelle raison rouge) et nouvel état à garder. */
export function nouvellesAlertes(avant: EtatConnu | null, s: SanteProjet, aujourdhui: Jour): { aEnvoyer: RaisonSante[]; etat: EtatConnu } {
  const rouges = s.details.filter((d) => d.niveau === "rouge");
  const deja = new Set(avant?.alertees ?? []);
  const aEnvoyer = rouges.filter((r) => !deja.has(r.code));
  return {
    aEnvoyer,
    etat: { niveau: s.niveau, rouges: rouges.map((r) => r.code), alertees: [...deja, ...aEnvoyer.map((r) => r.code)], le: aujourdhui },
  };
}

const nomCourt = (n: string, max = 40) => (n.length > max ? `${n.slice(0, max - 1).trimEnd()}…` : n);

/** « 🔴 <projet> : <raison>. <lien> » — PURE, refuse tout montant. */
export function texteAlerte(projet: string, raison: RaisonSante, lien: string): string {
  return textoSansMontant(`🔴 ${nomCourt(projet, 60)} : ${raison.texte}. ${lien}`);
}

export interface EntreeResume {
  enChantier: number;
  aDemarrer: number;
  aFacturer: number;
  projets: { nom: string; sante: SanteProjet }[];
}

export const LONGUEUR_RESUME = 480;

/**
 * Résumé du lundi, PUR : « Chantiers : 2 en chantier, 1 à démarrer, 1 à facturer. 🔴 <projet> (<raison>). 🟡 … ».
 * Au plus 480 caractères : les projets qui ne rentrent pas deviennent « (+N autres) ». null s'il n'y a aucun projet actif.
 */
export function texteResumeHebdo(e: EntreeResume): string | null {
  if (e.enChantier + e.aDemarrer === 0 && !e.projets.length) return null;
  const comptes = [e.enChantier && `${e.enChantier} en chantier`, e.aDemarrer && `${e.aDemarrer} à démarrer`, e.aFacturer && `${e.aFacturer} à facturer`].filter(Boolean);
  const tete = `Chantiers : ${comptes.join(", ") || "aucun en cours"}.`;
  const ordre = (n: NiveauSante) => (n === "rouge" ? 0 : n === "jaune" ? 1 : 2);
  const items = e.projets
    .filter((p) => p.sante.niveau !== "vert")
    .sort((a, b) => ordre(a.sante.niveau) - ordre(b.sante.niveau))
    .map((p) => ` ${p.sante.niveau === "rouge" ? "🔴" : "🟡"} ${nomCourt(p.nom)} (${p.sante.raisons[0]}).`);
  if (!items.length) return textoSansMontant(`${tete} Tout est au vert.`);
  let texte = tete;
  let pris = 0;
  for (const [i, it] of items.entries()) {
    const reste = items.length - i - 1;
    // On garde la place du « (+N autres) » au cas où les suivants ne rentreraient pas.
    const reserve = reste > 0 ? ` (+${reste} autres)`.length : 0;
    if ((texte + it).length + reserve > LONGUEUR_RESUME) break;
    texte += it;
    pris++;
  }
  const restants = items.length - pris;
  if (restants > 0) texte += ` (+${restants} autre${restants > 1 ? "s" : ""})`;
  return textoSansMontant(texte.slice(0, LONGUEUR_RESUME));
}

// ── Chargement ───────────────────────────────────────────────────────────────

export interface LigneSante extends SanteProjet {
  projectId: string;
  nom: string;
  status: string;
  etape: Etape | null;
  etapeLibelle: string | null;
  avancee: number | null;
  prevision: PrevisionFin | null;
  /** Chiffres du suivi du coût (montants : à ne montrer qu'aux rôles des finances, jamais dans un texto). */
  couts: { coutReel: number; coutReelCompare: number; coutPrevu: number | null; consommePct: number | null; projection: number | null; margeProjetee: number | null; heures: number; heuresPrevues: number | null } | null;
}

/** Statuts suivis par la santé. */
export const STATUTS_ACTIFS = ["PLANIFIE", "EN_COURS"] as const;
const MAX_PROJETS = 60;

/**
 * Santé des projets actifs (PLANIFIE / EN_COURS, non archivés) : tous, ou ceux de `ids` parmi eux (les autres sont
 * absents de la carte). Suivi du coût lu en groupe pour tous (lib/projects/sante-liste.ts).
 */
export async function santesProjets(ids?: string[], maintenant = new Date()): Promise<Map<string, LigneSante>> {
  const out = new Map<string, LigneSante>();
  if (ids && !ids.length) return out;
  const { db } = await prismaOrg();
  const projets = await db.project.findMany({
    where: { status: { in: [...STATUTS_ACTIFS] }, archivedAt: null, ...(ids ? { id: { in: ids } } : {}) },
    select: { id: true, name: true, status: true, dateDebut: true, dateFin: true },
    orderBy: { dateDebut: "asc" },
    take: MAX_PROJETS,
  });
  if (!projets.length) return out;
  const pids = projets.map((p) => p.id);
  const aujourdhui = jourQuebec(maintenant);
  const dans = { projectId: { in: pids } };
  const { calendrierOrg } = await import("./start");
  const [etats, starts, achats, todos, { cal }] = await Promise.all([
    etatsProjets(pids, maintenant),
    db.projectStart.findMany({ where: dans, select: { projectId: true, acompteMontant: true, acompteRecuLe: true, dateSignature: true, dateDebutStatut: true } }),
    db.shoppingItem.findMany({ where: { ...dans, statut: "A_ACHETER", dateCommandeAuPlusTard: { not: null } }, select: { projectId: true, dateCommandeAuPlusTard: true } }),
    db.todo.findMany({ where: { ...dans, statut: { not: "FAIT" }, echeance: { not: null } }, select: { projectId: true, echeance: true } }),
    calendrierOrg(db),
  ]);
  // Suivi du coût de tous les projets en une lecture groupée (une requête par table), mêmes chiffres que suiviCoutsProjet.
  const suivis = await suivisCoutsProjets(pids, maintenant, etats).catch((e: unknown) => {
    ignorerErreur("projets.sante")(e);
    return new Map<string, SuiviCouts>();
  });
  for (const p of projets) {
    const etat: LigneTableau | undefined = etats.get(p.id);
    const ps = starts.find((s) => s.projectId === p.id);
    const suivi = suivis.get(p.id) ?? null;
    const depotLimite = ps?.acompteMontant != null && !ps.acompteRecuLe && ps.dateSignature ? cal.decaler(cal.prochain(versJour(ps.dateSignature)), 3) : null;
    const debut = p.dateDebut ? versJour(p.dateDebut) : null;
    const fin = p.dateFin ? versJour(p.dateFin) : null;
    const avanceeTaches = etat ? (etat.avanceeSource === "taches" ? etat.avancee : null) : suivi?.avanceeSource === "taches" ? suivi.avancee : null;
    const sante = santeProjet({
      status: p.status, dateDebut: debut, dateFin: fin, depotLimite,
      dateAConfirmer: ps?.dateDebutStatut === "A_CONFIRMER",
      achatsEnRetard: achats.filter((a) => a.projectId === p.id && versJour(a.dateCommandeAuPlusTard!) < aujourdhui).length,
      // Échéance saisie comme une date (minuit UTC) : pas en retard le jour même (L2B-02).
      tachesEnRetard: todos.filter((t) => t.projectId === p.id && jourEcheance(t.echeance!) < aujourdhui).length,
      // Coût réel comparé au coût prévu à postes égaux (L2B-01) ; avancée d'après les dates : aucune conclusion de coût (L2B-13).
      coutReel: suivi?.coutReelCompare ?? null, coutPrevu: suivi?.coutPrevu ?? null, avancee: avanceeTaches,
      heuresPointees: suivi?.heures ?? 0, heuresPrevues: suivi?.heuresPrevues ?? null,
    }, aujourdhui);
    const prevision = suivi && (!etat || etat.avanceeSource === "taches") ? prevoirFin({ heuresParJour: suivi.points.map((x) => ({ jour: x.jour, heures: x.heures })), heuresPrevues: suivi.heuresPrevues, avancee: etat?.avancee ?? 0, finPrevue: fin }, aujourdhui, cal) : null;
    out.set(p.id, {
      projectId: p.id, nom: p.name, status: p.status, ...sante,
      etape: etat?.etape ?? null, etapeLibelle: etat?.libelle ?? null, avancee: etat?.avancee ?? null, prevision,
      couts: suivi ? { coutReel: suivi.coutReel, coutReelCompare: suivi.coutReelCompare, coutPrevu: suivi.coutPrevu, consommePct: suivi.consommePct, projection: suivi.projection, margeProjetee: suivi.margeProjetee, heures: suivi.heures, heuresPrevues: suivi.heuresPrevues } : null,
    });
  }
  return out;
}

/** Pastille de santé pour la liste des projets (par lot) : niveau et première raison ; absents = projets non actifs. */
export async function pastillesSante(ids: string[], maintenant = new Date()): Promise<Map<string, { niveau: NiveauSante; raison: string | null; raisons: string[] }>> {
  const m = await santesProjets(ids, maintenant);
  return new Map([...m].map(([id, s]) => [id, { niveau: s.niveau, raison: s.raisons[0] ?? null, raisons: s.raisons }]));
}
