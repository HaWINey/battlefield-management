/**
 * FEUILLE DE TEMPS D'ÉQUIPE (L9-07, vague 21) — règles PURES (sans base ; lecture et écriture : feuille-equipe-serveur.ts).
 *
 * Pour UN chantier et UN jour : les heures de chaque membre (lignes HEURES : employé ou compte, tâche facultative) et la
 * quantité posée par tâche (lignes QUANTITE : 42 m² de pavé, 18 m de bordure). Règles :
 *  - préremplissage depuis le pointage du jour (TimeClockEntry) et les affectations du Gantt ;
 *  - écart heures saisies ↔ heures pointées > 0,5 h par personne : SIGNALÉ, jamais corrigé. Le pointage reste la source
 *    de la PAIE ; la feuille ne crée ni ne modifie aucun pointage ;
 *  - taux réel d'une tâche = quantité ÷ heures de la tâche (heures sans tâche attribuées à la seule tâche de la feuille).
 * Jamais de prix ni de taux en dollars : les taux sont en unités par heure-personne.
 */

export type TypeLigne = "HEURES" | "QUANTITE";
export const STATUTS_FEUILLE = ["BROUILLON", "SOUMISE", "APPROUVEE"] as const;
export type StatutFeuille = (typeof STATUTS_FEUILLE)[number];

/** Écart toléré entre la feuille et le pointage, par personne (heures). */
export const SEUIL_ECART_H = 0.5;
export const MAX_LIGNES = 200;

export interface LigneFeuille {
  type: TypeLigne;
  resourceId?: string | null;
  userId?: string | null;
  scheduleTaskId?: string | null;
  heures?: number | null;
  quantite?: number | null;
  unite?: string | null;
}

/** Tâche du Gantt active ce jour-là sur le chantier. */
export interface TacheJour {
  id: string;
  nom: string;
  unite: string | null;
  quantitePrevue: number | null;
  heuresPrevues: number | null;
  /** Compte assigné directement à la barre. */
  assigneUserId: string | null;
  /** Employés (Resource EMPLOYE) affectés à la tâche. */
  employes: string[];
}

/** Quart du jour (heures null = quart encore ouvert). */
export interface PointageJour { resourceId: string; userId: string | null; heures: number | null }
export interface EmployeConnu { id: string; nom: string; userId: string | null }

const r2 = (n: number) => Math.round(n * 100) / 100;
const r4 = (n: number) => Math.round(n * 10000) / 10000;

/** « emp:<resourceId> » ou « usr:<userId> » ; null si la ligne ne désigne personne. */
export function clePersonne(l: { resourceId?: string | null; userId?: string | null }): string | null {
  return l.resourceId ? `emp:${l.resourceId}` : l.userId ? `usr:${l.userId}` : null;
}

/** « AAAA-MM-JJ » valide (date réelle). */
export function jourValide(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(v);
}

/** Heures pointées par personne (clé emp:/usr:) ; `enCours` = un quart encore ouvert. */
export function heuresPointees(pointages: PointageJour[]): Map<string, { heures: number; enCours: boolean }> {
  const m = new Map<string, { heures: number; enCours: boolean }>();
  for (const p of pointages) {
    const k = `emp:${p.resourceId}`;
    const x = m.get(k) ?? { heures: 0, enCours: false };
    if (p.heures == null) x.enCours = true;
    else x.heures = r2(x.heures + p.heures);
    m.set(k, x);
  }
  return m;
}

/**
 * Lignes proposées quand la feuille n'existe pas encore : une ligne HEURES par personne (affectée au Gantt ce jour-là
 * ou ayant pointé), heures = heures pointées (vides sans pointage fermé), tâche = sa seule tâche du jour s'il n'en a
 * qu'une ; puis une ligne QUANTITE (vide) par tâche du jour, dans l'unité de la tâche.
 */
export function preremplir(taches: TacheJour[], pointages: PointageJour[], employes: EmployeConnu[]): LigneFeuille[] {
  const parUser = new Map(employes.filter((e) => e.userId).map((e) => [e.userId!, e]));
  const personnes = new Map<string, { resourceId: string | null; userId: string | null; taches: Set<string> }>();
  const ajouter = (resourceId: string | null, userId: string | null, tacheId: string | null) => {
    const k = clePersonne({ resourceId, userId });
    if (!k) return;
    const p = personnes.get(k) ?? { resourceId, userId: resourceId ? null : userId, taches: new Set<string>() };
    if (tacheId) p.taches.add(tacheId);
    personnes.set(k, p);
  };
  for (const t of taches) {
    for (const r of t.employes) ajouter(r, null, t.id);
    if (t.assigneUserId) {
      const e = parUser.get(t.assigneUserId);
      ajouter(e?.id ?? null, e ? null : t.assigneUserId, t.id);
    }
  }
  for (const p of pointages) ajouter(p.resourceId, null, null);
  const pointe = heuresPointees(pointages);
  const lignes: LigneFeuille[] = [];
  for (const [k, p] of personnes) {
    const h = pointe.get(k);
    const tache = p.taches.size === 1 ? [...p.taches][0] : taches.length === 1 ? taches[0].id : null;
    lignes.push({ type: "HEURES", resourceId: p.resourceId, userId: p.userId, scheduleTaskId: tache, heures: h && h.heures > 0 ? h.heures : null });
  }
  for (const t of taches) lignes.push({ type: "QUANTITE", scheduleTaskId: t.id, quantite: null, unite: t.unite ?? "" });
  return lignes;
}

/**
 * Nettoie et vérifie les lignes reçues. Lignes vides (heures ou quantité absentes) retirées. Erreur en texte, sinon les
 * lignes arrondies (heures au centième, quantités à 4 décimales).
 */
export function normaliserLignes(brutes: LigneFeuille[]): { ok: true; lignes: LigneFeuille[] } | { ok: false; error: string } {
  if (!Array.isArray(brutes)) return { ok: false, error: "Lignes invalides." };
  if (brutes.length > MAX_LIGNES) return { ok: false, error: `Au plus ${MAX_LIGNES} lignes.` };
  const lignes: LigneFeuille[] = [];
  const vus = new Set<string>();
  const totalParPersonne = new Map<string, number>();
  for (const b of brutes) {
    const tache = typeof b?.scheduleTaskId === "string" && b.scheduleTaskId ? b.scheduleTaskId : null;
    if (b?.type === "HEURES") {
      if (b.heures == null || (b.heures as unknown) === "") continue;
      const resourceId = typeof b.resourceId === "string" && b.resourceId ? b.resourceId : null;
      const userId = !resourceId && typeof b.userId === "string" && b.userId ? b.userId : null;
      const k = clePersonne({ resourceId, userId });
      if (!k) return { ok: false, error: "Chaque ligne d'heures doit désigner une personne." };
      const h = Number(b.heures);
      if (!Number.isFinite(h) || h < 0 || h > 24) return { ok: false, error: "Heures invalides (0 à 24)." };
      const cle = `H|${k}|${tache ?? ""}`;
      if (vus.has(cle)) return { ok: false, error: "La même personne est inscrite deux fois sur la même tâche." };
      vus.add(cle);
      const total = r2((totalParPersonne.get(k) ?? 0) + h);
      if (total > 24) return { ok: false, error: "Plus de 24 h pour une même personne." };
      totalParPersonne.set(k, total);
      lignes.push({ type: "HEURES", resourceId, userId, scheduleTaskId: tache, heures: r2(h) });
    } else if (b?.type === "QUANTITE") {
      if (b.quantite == null || (b.quantite as unknown) === "") continue;
      if (!tache) return { ok: false, error: "Chaque quantité doit être liée à une tâche." };
      const q = Number(b.quantite);
      if (!Number.isFinite(q) || q < 0 || q > 10_000_000) return { ok: false, error: "Quantité invalide." };
      const unite = typeof b.unite === "string" ? b.unite.trim().slice(0, 20) : "";
      if (!unite) return { ok: false, error: "Indique l'unité de chaque quantité (m², m, vg³…)." };
      const cle = `Q|${tache}`;
      if (vus.has(cle)) return { ok: false, error: "Une seule quantité par tâche." };
      vus.add(cle);
      lignes.push({ type: "QUANTITE", scheduleTaskId: tache, quantite: r4(q), unite });
    } else return { ok: false, error: "Type de ligne inconnu." };
  }
  return { ok: true, lignes };
}

/**
 * Heures par tâche : heures des lignes liées à la tâche ; les heures SANS tâche vont à la seule tâche de la feuille
 * (lignes d'heures ou de quantité) quand il n'y en a qu'une, sinon elles restent non réparties.
 */
export function heuresParTache(lignes: LigneFeuille[]): { parTache: Map<string, number>; nonReparties: number } {
  const parTache = new Map<string, number>();
  let sans = 0;
  const taches = new Set<string>();
  for (const l of lignes) if (l.scheduleTaskId) taches.add(l.scheduleTaskId);
  for (const l of lignes) {
    if (l.type !== "HEURES" || !(Number(l.heures) > 0)) continue;
    if (l.scheduleTaskId) parTache.set(l.scheduleTaskId, r2((parTache.get(l.scheduleTaskId) ?? 0) + Number(l.heures)));
    else sans = r2(sans + Number(l.heures));
  }
  if (sans > 0 && taches.size === 1) {
    const t = [...taches][0];
    parTache.set(t, r2((parTache.get(t) ?? 0) + sans));
    sans = 0;
  }
  return { parTache, nonReparties: sans };
}

export interface TauxTache {
  scheduleTaskId: string;
  quantite: number;
  unite: string;
  heures: number;
  /** Unités par heure-personne ; null sans heures attribuées à la tâche. */
  taux: number | null;
  /** Taux de l'estimation (quantité prévue ÷ heures prévues), null s'il manque. */
  tauxPrevu: number | null;
}

/** Taux réel du jour par tâche (lignes QUANTITE), comparé au taux de l'estimation quand la tâche le donne. */
export function tauxParTache(lignes: LigneFeuille[], taches: Pick<TacheJour, "id" | "quantitePrevue" | "heuresPrevues">[] = []): TauxTache[] {
  const { parTache } = heuresParTache(lignes);
  const prevu = new Map(taches.map((t) => [t.id, t.quantitePrevue && t.heuresPrevues && t.quantitePrevue > 0 && t.heuresPrevues > 0 ? r2(t.quantitePrevue / t.heuresPrevues) : null]));
  return lignes
    .filter((l) => l.type === "QUANTITE" && l.scheduleTaskId && Number(l.quantite) > 0)
    .map((l) => {
      const heures = parTache.get(l.scheduleTaskId!) ?? 0;
      const quantite = Number(l.quantite);
      return { scheduleTaskId: l.scheduleTaskId!, quantite, unite: l.unite ?? "", heures, taux: heures > 0 ? r2(quantite / heures) : null, tauxPrevu: prevu.get(l.scheduleTaskId!) ?? null };
    });
}

export interface EcartPersonne { cle: string; feuille: number; pointe: number; ecart: number; enCours: boolean }

/**
 * Écarts entre les heures de la feuille et le pointage, par personne : |feuille − pointé| > 0,5 h, ou quart encore ouvert
 * pour quelqu'un inscrit sur la feuille. SIGNAL seulement : rien n'est corrigé.
 */
export function ecarts(lignes: LigneFeuille[], pointages: PointageJour[], seuil = SEUIL_ECART_H): EcartPersonne[] {
  const feuille = new Map<string, number>();
  for (const l of lignes) {
    const k = l.type === "HEURES" ? clePersonne(l) : null;
    if (k) feuille.set(k, r2((feuille.get(k) ?? 0) + Number(l.heures ?? 0)));
  }
  const pointe = heuresPointees(pointages);
  const cles = new Set([...feuille.keys(), ...pointe.keys()]);
  const out: EcartPersonne[] = [];
  for (const k of cles) {
    const f = feuille.get(k) ?? 0;
    const p = pointe.get(k) ?? { heures: 0, enCours: false };
    const ecart = r2(f - p.heures);
    if (Math.abs(ecart) > seuil || (p.enCours && feuille.has(k))) out.push({ cle: k, feuille: f, pointe: p.heures, ecart, enCours: p.enCours });
  }
  return out.sort((a, b) => Math.abs(b.ecart) - Math.abs(a.ecart));
}

/** Phrase d'un écart (le nom est fourni par l'appelant). */
export function texteEcart(nom: string, e: EcartPersonne): string {
  const f = e.feuille.toLocaleString("fr-CA");
  const p = e.pointe.toLocaleString("fr-CA");
  if (e.enCours) return `${nom} : quart encore ouvert au pointage (feuille ${f} h, pointé jusqu'ici ${p} h)`;
  return `${nom} : ${f} h sur la feuille, ${p} h au pointage (${e.ecart > 0 ? "+" : ""}${e.ecart.toLocaleString("fr-CA")} h). Le pointage reste celui de la paie.`;
}

/**
 * Cumul des feuilles APPROUVÉES par tâche, pour les observations de productivité (taux réels) : seulement les jours où
 * la tâche a à la fois une quantité et des heures attribuées.
 */
export function cumulTaches(feuilles: { jour: string; lignes: LigneFeuille[] }[]): Map<string, { quantite: number; heures: number; dernierJour: string }> {
  const m = new Map<string, { quantite: number; heures: number; dernierJour: string }>();
  for (const f of feuilles) {
    for (const t of tauxParTache(f.lignes)) {
      if (!(t.heures > 0)) continue;
      const x = m.get(t.scheduleTaskId) ?? { quantite: 0, heures: 0, dernierJour: f.jour };
      x.quantite = r4(x.quantite + t.quantite);
      x.heures = r2(x.heures + t.heures);
      if (f.jour > x.dernierJour) x.dernierJour = f.jour;
      m.set(t.scheduleTaskId, x);
    }
  }
  return m;
}

/** Heures attribuées à une tâche dans des feuilles approuvées (calibration « Terminer » : la feuille avant le pointage). */
export function heuresTacheFeuilles(feuilles: { lignes: LigneFeuille[] }[], scheduleTaskId: string): number {
  return r2(feuilles.reduce((s, f) => s + (heuresParTache(f.lignes).parTache.get(scheduleTaskId) ?? 0), 0));
}

export type ModeAcces = "lire" | "ecrire";

/**
 * Droits sur la feuille d'un chantier un jour donné. Bureau (ADMIN, OFFICE, SUPERADMIN) : tout. Chargé de projet : les
 * projets dont il est responsable. Terrain (FIELD) : seulement un chantier où il est affecté ce jour-là ; il écrit la
 * feuille dont il est le chef, ou la crée (il en devient le chef) quand elle n'existe pas encore.
 */
export function droitFeuille(p: { role: string; userId: string; responsable: boolean; affecte: boolean; chefId: string | null }): { lire: boolean; ecrire: boolean; bureau: boolean } {
  const bureau = p.role === "SUPERADMIN" || p.role === "ADMIN" || p.role === "OFFICE";
  if (bureau) return { lire: true, ecrire: true, bureau };
  if (p.role === "CHARGE_PROJET") return { lire: p.responsable, ecrire: p.responsable, bureau };
  if (p.role === "FIELD") return { lire: p.affecte, ecrire: p.affecte && (p.chefId === null || p.chefId === p.userId), bureau };
  return { lire: false, ecrire: false, bureau };
}

/** Transition de statut permise ? Message d'erreur, ou null. Approuvée = verrouillée. */
export function refusTransition(statut: string, vers: "SOUMISE" | "APPROUVEE", bureau: boolean): string | null {
  if (statut === "APPROUVEE") return "Feuille déjà approuvée : elle est verrouillée.";
  if (vers === "SOUMISE") return statut === "SOUMISE" ? "Feuille déjà soumise au bureau." : null;
  if (!bureau) return "Seul le bureau approuve une feuille d'équipe.";
  return null;
}
