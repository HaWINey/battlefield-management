/**
 * Lot 5 (L5-04) — pointage qui marche sans réseau : règles PURES des « gestes » de pointage (entrée, sortie, pause,
 * reprise) gardés dans le téléphone puis envoyés à la route stable POST /api/terrain/pointage.
 * Ni base, ni React : importé par le téléphone (exécuteur de la file) ET par la route (validation, heure, décision).
 *
 * Heure retenue (décision D-B de l'admin EN ATTENTE → choix prudent) :
 *  - celle du TOUCHER sur le téléphone, corrigée de l'écart d'horloge du téléphone (écart = heure de réception du
 *    serveur − heure d'envoi lue sur le téléphone ; même règle que le porte-à-porte T4.2), jamais dans le futur ;
 *  - l'heure brute du téléphone est gardée à part (clockInAppareil / clockOutAppareil : preuve) ;
 *  - « À CONFIRMER » par le bureau, au lieu d'être accepté tel quel, si : reçu plus de 48 h après le geste, heure du
 *    téléphone dans le futur, entrée avant la sortie précédente, sortie avant l'entrée.
 *  - Pointage OUBLIÉ (Q-2, même règle que clockIn / clockOut de lib/actions/timeclock.ts) : quart ouvert depuis plus
 *    de 16 h à l'heure du geste = entrée ou sortie REFUSÉE (messageOubli), rien n'est fermé d'office ; le bureau
 *    inscrit l'heure de fin (Pointage → Gestion).
 *    Le schéma n'a pas de champ « à confirmer » (aucune migration) : l'entrée reste NON APPROUVÉE (la main-d'œuvre
 *    n'est comptabilisée que pour les pointages approuvés) avec une note qui commence par NOTE_A_CONFIRMER, et
 *    l'heure est ramenée dans les bornes (jamais d'heures payées en plus sur la seule foi d'une horloge de téléphone).
 */
import { partiesQuebec } from "@/lib/fuseau-quebec";
import type { ElementFile, ResultatEnvoi } from "@/lib/hors-ligne/file";
import { ID_CLIENT_RE, resultatDeReponse } from "@/lib/hors-ligne/terrain";

export const TYPES_GESTE = ["ENTREE", "SORTIE", "PAUSE", "REPRISE"] as const;
export type TypeGeste = (typeof TYPES_GESTE)[number];

/** Genre de la file du terrain (décompte « 1 pointage en attente d'envoi »). */
export const GENRE_POINTAGE = "pointage";
/** Route API STABLE (jamais une action serveur : son identifiant change à chaque build). */
export const ROUTE_POINTAGE = "/api/terrain/pointage";
export const MAX_LOT_GESTES = 20;

const MINUTE = 60_000;
const HEURE = 60 * MINUTE;
/** Au-delà, le geste a vraiment attendu dans le téléphone : pointage marqué « hors ligne ». */
export const SEUIL_HORS_LIGNE_MS = 2 * MINUTE;
/** Reçu plus tard que ça après le geste : à confirmer par le bureau (D-B, proposé : 48 h). */
export const RETARD_A_CONFIRMER_MS = 48 * HEURE;
/** Heure du téléphone plus avancée que l'heure de réception au-delà de cette marge : incohérente. */
export const TOLERANCE_FUTUR_MS = 2 * MINUTE;
/** Quart ouvert depuis plus longtemps que ça = pointage oublié : geste refusé (même seuil que QUART_OUBLIE_MS de clockIn). */
export const DUREE_MAX_QUART_MS = 16 * HEURE;
/** Sortie / pause dont l'entrée n'est pas encore arrivée : on attend au plus ce temps, ensuite refus. */
export const ATTENTE_MAX_MS = 72 * HEURE;

/** Début de la note d'un pointage à confirmer (filtre du MCP et repère pour le bureau). */
export const NOTE_A_CONFIRMER = "Hors ligne, à confirmer";
export const MESSAGE_DEJA_POINTE = "Vous êtes déjà poinçonné.";
export const MESSAGE_AUCUN_ACTIF = "Aucun poinçon actif.";
export const MESSAGE_POUR_SOI = "Un employé ne pointe que pour lui-même.";
/** Même message que messageOubli de lib/actions/timeclock.ts (heure de Québec). */
export function messageOubli(clockIn: Date): string {
  return `Pointage oublié : tu es pointé depuis le ${heureQuebecCourte(clockIn)}. Le bureau doit d'abord inscrire ton heure de fin (Pointage → Gestion).`;
}

/** Ce que le téléphone garde (charge de l'élément de file ; l'idClient est la clé de l'élément). */
export interface ChargePointage {
  type: TypeGeste;
  /** Heure du TOUCHER lue sur le téléphone (ISO). */
  faitLe: string;
  projectId?: string | null;
  taskId?: string | null;
  lat?: number | null;
  lng?: number | null;
  photo?: string | null;
  /** Sortie / pause / reprise : idClient de l'entrée faite sur ce téléphone (si elle a été mise en file ici). */
  entreeIdClient?: string | null;
  /** Reprise : idClient de la pause faite sur ce téléphone. */
  pauseIdClient?: string | null;
}

/** Un geste tel que reçu par la route (charge + idClient + heure d'envoi du téléphone). */
export interface GestePointage extends ChargePointage {
  idClient: string;
  envoyeLe?: string | null;
}

export type ResultatGeste =
  | { idClient: string; ok: true; deja: boolean; entreeId: string | null; heure: string | null; horsLigne: boolean; aConfirmer: boolean }
  | { idClient: string; ok: false; raison: string; attendre?: boolean };

// ── Validation ──────────────────────────────────────────────────────────────────────────────

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const PHOTO_RE = /^[\w\-./]{1,300}$/;
const dateValide = (v: unknown): v is string => typeof v === "string" && v.length <= 40 && Number.isFinite(new Date(v).getTime());
const nombreOuNul = (v: unknown, min: number, max: number): number | null | false => {
  if (v === undefined || v === null || v === "") return null;
  return typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : false;
};
const idOuNul = (v: unknown): string | null | false => {
  if (v === undefined || v === null || v === "") return null;
  return typeof v === "string" && ID_RE.test(v) ? v : false;
};
const cleOuNulle = (v: unknown): string | null | false => {
  if (v === undefined || v === null || v === "") return null;
  return typeof v === "string" && ID_CLIENT_RE.test(v) ? v : false;
};

/**
 * Valide un geste reçu. L'employé est TOUJOURS celui de la session : un geste qui nomme un employé (resourceId,
 * userId…) est refusé, jamais appliqué à quelqu'un d'autre.
 */
export function validerGeste(v: unknown): { ok: true; geste: GestePointage } | { ok: false; idClient: string | null; raison: string } {
  if (!v || typeof v !== "object" || Array.isArray(v)) return { ok: false, idClient: null, raison: "Geste illisible." };
  const g = v as Record<string, unknown>;
  const idClient = typeof g.idClient === "string" && ID_CLIENT_RE.test(g.idClient) ? g.idClient : null;
  if (!idClient) return { ok: false, idClient: null, raison: "idClient invalide (8 à 64 lettres, chiffres ou tirets)." };
  const ko = (raison: string) => ({ ok: false as const, idClient, raison });
  for (const k of ["resourceId", "userId", "employeId", "employeeId"]) if (g[k] !== undefined && g[k] !== null) return ko(MESSAGE_POUR_SOI);
  if (typeof g.type !== "string" || !(TYPES_GESTE as readonly string[]).includes(g.type)) return ko("Type de pointage inconnu.");
  if (!dateValide(g.faitLe)) return ko("Heure du pointage illisible.");
  if (g.envoyeLe !== undefined && g.envoyeLe !== null && !dateValide(g.envoyeLe)) return ko("Heure d'envoi illisible.");
  const projectId = idOuNul(g.projectId);
  const taskId = idOuNul(g.taskId);
  if (projectId === false || taskId === false) return ko("Chantier ou tâche invalide.");
  const lat = nombreOuNul(g.lat, -90, 90);
  const lng = nombreOuNul(g.lng, -180, 180);
  if (lat === false || lng === false) return ko("Position invalide.");
  let photo: string | null = null;
  if (g.photo !== undefined && g.photo !== null && g.photo !== "") {
    if (typeof g.photo !== "string" || !PHOTO_RE.test(g.photo) || g.photo.includes("..")) return ko("Photo invalide.");
    photo = g.photo;
  }
  const entreeIdClient = cleOuNulle(g.entreeIdClient);
  const pauseIdClient = cleOuNulle(g.pauseIdClient);
  if (entreeIdClient === false || pauseIdClient === false) return ko("Référence de pointage invalide.");
  return {
    ok: true,
    geste: {
      idClient,
      type: g.type as TypeGeste,
      faitLe: g.faitLe,
      envoyeLe: (g.envoyeLe as string | null | undefined) ?? null,
      projectId,
      taskId: projectId ? taskId : null,
      lat: lat !== null && lng !== null ? lat : null,
      lng: lat !== null && lng !== null ? lng : null,
      photo,
      entreeIdClient,
      pauseIdClient,
    },
  };
}

// ── Heure ───────────────────────────────────────────────────────────────────────────────────

export interface HeureGeste {
  /** Heure retenue (corrigée, jamais après la réception). */
  heure: Date;
  /** Heure brute du téléphone (preuve). */
  appareil: Date;
  /** L'heure du téléphone (corrigée) tombait dans le futur. */
  futur: boolean;
  /** Réception − heure retenue. */
  retardMs: number;
  horsLigne: boolean;
}

/** Heure du geste : `faitLe` corrigé de l'écart d'horloge du téléphone (réception − `envoyeLe`), plafonné à la réception. */
export function heureDuGeste(faitLe: Date, envoyeLe: Date | null, recuLe: Date): HeureGeste {
  const ecart = envoyeLe && Number.isFinite(envoyeLe.getTime()) ? recuLe.getTime() - envoyeLe.getTime() : 0;
  const corrigee = faitLe.getTime() + ecart;
  const futur = corrigee > recuLe.getTime() + TOLERANCE_FUTUR_MS;
  const heure = new Date(Math.min(corrigee, recuLe.getTime()));
  const retardMs = recuLe.getTime() - heure.getTime();
  return { heure, appareil: faitLe, futur, retardMs, horsLigne: retardMs > SEUIL_HORS_LIGNE_MS };
}

/** « 16 déc. 7 h 02 » en heure de Québec (notes lues par le bureau ; le conteneur est en UTC). */
export function heureQuebecCourte(d: Date): string {
  const p = partiesQuebec(d);
  const mois = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."][p.mois - 1];
  return `${p.jour} ${mois} ${p.heure} h ${String(p.minute).padStart(2, "0")}`;
}

// ── Machine d'états ─────────────────────────────────────────────────────────────────────────

export interface EntreeOuverte {
  id: string;
  clockIn: Date;
  idClient: string | null;
  pauseOuverte: { id: string; debut: Date } | null;
}

export interface EtatEmploye {
  ouverte: EntreeOuverte | null;
  /** Fin du dernier quart fermé (cohérence d'une entrée). */
  derniereSortie: Date | null;
  /** Sortie / pause / reprise avec `entreeIdClient` : l'entrée visée existe-t-elle déjà au serveur ? */
  entreeVisee?: "connue" | "inconnue" | null;
  /** Reprise avec `pauseIdClient` : la pause visée (absente = pas encore arrivée). */
  pauseVisee?: { id: string; entreeId: string; debut: Date; ouverte: boolean } | "inconnue" | null;
}

export type Decision =
  | { faire: "creerEntree"; heure: Date; raisons: string[] }
  | { faire: "fermerEntree"; entreeId: string; heure: Date; raisons: string[] }
  | { faire: "ouvrirPause"; entreeId: string; heure: Date; raisons: string[] }
  | { faire: "fermerPause"; entreeId: string; pauseId: string; heure: Date; raisons: string[] }
  | { faire: "rien"; entreeId: string | null }
  | { faire: "attendre"; raison: string }
  | { faire: "refus"; raison: string };

const h = (d: Date) => heureQuebecCourte(d);

/** Raisons communes : heure du téléphone dans le futur, reçu trop tard. */
function raisonsHeure(t: HeureGeste): string[] {
  const r: string[] = [];
  if (t.futur) r.push("heure du téléphone dans le futur");
  if (t.retardMs > RETARD_A_CONFIRMER_MS) r.push(`reçu ${Math.round(t.retardMs / HEURE)} h après le pointage`);
  return r;
}

/** Attendre l'entrée / la pause pas encore arrivée (bornée), sinon refus définitif. */
function attendreOuRefus(t: HeureGeste, attente: string, refus: string): Decision {
  return t.retardMs <= ATTENTE_MAX_MS ? { faire: "attendre", raison: attente } : { faire: "refus", raison: refus };
}

/**
 * Entrée visée par une sortie / pause : l'entrée ouverte si elle correspond (ou si le geste ne vise rien de précis),
 * sinon « attendre » (l'entrée faite sur ce téléphone n'est pas encore arrivée) ou refus.
 */
function entreeVisee(etat: EtatEmploye, g: GestePointage, t: HeureGeste): EntreeOuverte | Decision {
  const o = etat.ouverte;
  if (g.entreeIdClient) {
    if (o && o.idClient === g.entreeIdClient) return o;
    if (etat.entreeVisee !== "connue") return attendreOuRefus(t, "L'entrée de ce pointage n'est pas encore arrivée.", "L'entrée de ce pointage n'est jamais arrivée au serveur.");
    return { faire: "refus", raison: "Ce quart est déjà fermé (par le bureau ou un autre appareil)." };
  }
  return o ?? { faire: "refus", raison: MESSAGE_AUCUN_ACTIF };
}
const estDecision = (x: EntreeOuverte | Decision): x is Decision => "faire" in x;

/**
 * Ce que le geste fait, d'après l'état de l'employé (lu SOUS VERROU par la route). Pur.
 *  - entrée sur un quart ouvert = refus « déjà poinçonné » (« pointage oublié » s'il est ouvert depuis plus de 16 h,
 *    sortie qui ferait un quart de plus de 16 h = refus « pointage oublié ») ; sortie / pause sans quart = refus (ou attente bornée si
 *    l'entrée de ce téléphone n'est pas encore arrivée) ; reprise sans pause = rien (déjà repris) ;
 *  - l'heure est ramenée dans les bornes (entrée ≥ sortie précédente, sortie ≥ entrée, pause dans le quart) et
 *    chaque écart devient une raison « à confirmer ».
 */
export function deciderGeste(etat: EtatEmploye, g: GestePointage, t: HeureGeste): Decision {
  const raisons = raisonsHeure(t);
  switch (g.type) {
    case "ENTREE": {
      if (etat.ouverte) {
        const oubli = t.heure.getTime() - etat.ouverte.clockIn.getTime() > DUREE_MAX_QUART_MS;
        return { faire: "refus", raison: oubli ? messageOubli(etat.ouverte.clockIn) : MESSAGE_DEJA_POINTE };
      }
      let heure = t.heure;
      if (etat.derniereSortie && heure < etat.derniereSortie) {
        raisons.push(`entrée (${h(heure)}) avant la sortie précédente (${h(etat.derniereSortie)})`);
        heure = etat.derniereSortie;
      }
      return { faire: "creerEntree", heure, raisons };
    }
    case "SORTIE": {
      const o = entreeVisee(etat, g, t);
      if (estDecision(o)) return o;
      let heure = t.heure;
      if (heure.getTime() <= o.clockIn.getTime()) {
        raisons.push(`sortie (${h(heure)}) avant l'entrée (${h(o.clockIn)})`);
        heure = o.clockIn;
      } else if (heure.getTime() - o.clockIn.getTime() > DUREE_MAX_QUART_MS) {
        return { faire: "refus", raison: messageOubli(o.clockIn) };
      }
      return { faire: "fermerEntree", entreeId: o.id, heure, raisons };
    }
    case "PAUSE": {
      const o = entreeVisee(etat, g, t);
      if (estDecision(o)) return o;
      if (o.pauseOuverte) return { faire: "refus", raison: "Pause déjà en cours." };
      const heure = t.heure < o.clockIn ? o.clockIn : t.heure;
      return { faire: "ouvrirPause", entreeId: o.id, heure, raisons };
    }
    case "REPRISE": {
      let pause: { id: string; entreeId: string; debut: Date } | null = null;
      if (g.pauseIdClient) {
        const p = etat.pauseVisee;
        if (!p || p === "inconnue") return attendreOuRefus(t, "La pause de ce pointage n'est pas encore arrivée.", "La pause de ce pointage n'est jamais arrivée au serveur.");
        if (!p.ouverte) return { faire: "rien", entreeId: p.entreeId };
        pause = p;
      } else if (etat.ouverte?.pauseOuverte) {
        pause = { ...etat.ouverte.pauseOuverte, entreeId: etat.ouverte.id };
      }
      // Rien à reprendre : déjà repris (renvoi) ou quart fermé (la sortie ferme la pause).
      if (!pause) return { faire: "rien", entreeId: etat.ouverte?.id ?? null };
      const heure = t.heure < pause.debut ? pause.debut : t.heure;
      return { faire: "fermerPause", entreeId: pause.entreeId, pauseId: pause.id, heure, raisons };
    }
  }
}

/** Note « à confirmer » ajoutée à celle de l'entrée (le bureau la lit dans /pointage/gestion). */
export function noteAConfirmer(noteActuelle: string | null, type: TypeGeste, raisons: string[], appareil: Date): string | null {
  if (!raisons.length) return noteActuelle;
  const libelle = { ENTREE: "entrée", SORTIE: "sortie", PAUSE: "pause", REPRISE: "reprise" }[type];
  const ajout = `${NOTE_A_CONFIRMER} (${libelle}) : ${raisons.join(" ; ")} ; heure du téléphone ${heureQuebecCourte(appareil)}.`;
  return noteActuelle ? `${noteActuelle} | ${ajout}` : ajout;
}

/** Vrai si la note marque un pointage à confirmer. */
export function estAConfirmer(note: string | null | undefined): boolean {
  return !!note && note.includes(NOTE_A_CONFIRMER);
}

// ── Côté téléphone : exécuteur de la file ───────────────────────────────────────────────────

/** Résultat d'un geste (réponse de la route) → résultat pour la file. */
export function resultatDuGeste(r: ResultatGeste | null | undefined): ResultatEnvoi {
  if (!r || typeof r !== "object") return { erreur: "Réponse du serveur illisible." };
  if (r.ok) return "ok";
  if (r.attendre) return "attendre";
  return { erreur: r.raison || "Pointage refusé.", definitif: true };
}

/**
 * Envoie UN geste en file (lot de 1). L'idClient est la clé de l'élément ; l'heure d'envoi est lue au moment de
 * l'envoi (le serveur en déduit l'écart d'horloge du téléphone). `f` : injectable pour les tests.
 */
export async function envoyerGestePointage(e: ElementFile<unknown>, f: typeof fetch = fetch, maintenant: () => Date = () => new Date()): Promise<ResultatEnvoi> {
  const corps = { gestes: [{ ...(e.charge as ChargePointage), idClient: e.cle, envoyeLe: maintenant().toISOString() }] };
  let res: Response;
  try {
    res = await f(ROUTE_POINTAGE, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corps), credentials: "same-origin" });
  } catch {
    return resultatDeReponse(null);
  }
  const data = (await res.json().catch(() => null)) as { error?: unknown; resultats?: ResultatGeste[] } | null;
  if (!res.ok) return resultatDeReponse(res.status, typeof data?.error === "string" ? data.error : undefined);
  return resultatDuGeste(data?.resultats?.[0]);
}

// ── Côté téléphone : état affiché pendant que des gestes attendent ──────────────────────────

export interface GesteLocal {
  idClient: string;
  type: TypeGeste;
  faitLe: string;
  projectName: string | null;
}

export interface EtatAffiche {
  actif: {
    clockIn: string;
    projectName: string | null;
    onBreak: boolean;
    /** Ce quart (ou sa pause) n'est pas encore confirmé par le serveur. */
    enAttente: boolean;
    /** Entrée faite sur ce téléphone (référence envoyée avec la sortie / la pause). */
    entreeIdClient: string | null;
    /** Pause faite sur ce téléphone (référence envoyée avec la reprise). */
    pauseIdClient: string | null;
  } | null;
  /** Heure (ISO) d'une sortie gardée dans le téléphone, pas encore confirmée. */
  sortieEnAttente: string | null;
}

/**
 * État montré à l'employé = état du serveur + gestes encore dans le téléphone (dans l'ordre). Pur.
 * « En poste depuis 7 h 02 · en attente d'envoi » sans attendre le réseau.
 */
export function etatAffiche(
  serveur: { clockIn: string; projectName: string | null; onBreak: boolean; idClient?: string | null } | null,
  locaux: GesteLocal[],
): EtatAffiche {
  let actif: EtatAffiche["actif"] = serveur
    ? { clockIn: serveur.clockIn, projectName: serveur.projectName, onBreak: serveur.onBreak, enAttente: false, entreeIdClient: serveur.idClient ?? null, pauseIdClient: null }
    : null;
  let sortieEnAttente: string | null = null;
  for (const l of locaux) {
    if (l.type === "ENTREE") {
      actif = { clockIn: l.faitLe, projectName: l.projectName, onBreak: false, enAttente: true, entreeIdClient: l.idClient, pauseIdClient: null };
      sortieEnAttente = null;
    } else if (l.type === "SORTIE") {
      actif = null;
      sortieEnAttente = l.faitLe;
    } else if (actif && l.type === "PAUSE") {
      actif = { ...actif, onBreak: true, enAttente: true, pauseIdClient: l.idClient };
    } else if (actif && l.type === "REPRISE") {
      actif = { ...actif, onBreak: false, enAttente: true, pauseIdClient: null };
    }
  }
  return { actif, sortieEnAttente };
}
