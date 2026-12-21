"use client";
/**
 * Lot 5 (L5-01) — file hors ligne du TERRAIN (écrans /m/*), généralisée de celle du relevé
 * (`app/(app)/fiches/[id]/croquis/terrain/use-hors-ligne.ts`, qui reste telle quelle pour le relevé).
 *
 * - UNE file pour tout l'appareil, gardée dans IndexedDB (base « terrain-hors-ligne ») AVANT tout envoi.
 * - État partagé au niveau du module : le bandeau du gabarit /m et une page qui met en file voient la même chose,
 *   et un seul vidage tourne à la fois (pas d'envoi en double depuis deux composants).
 * - Safari iOS n'a pas de Background Sync : la file se vide à l'ouverture, au retour au premier plan, au retour du
 *   réseau (useAuReveil, comme le porte-à-porte), toutes les 30 s quand la page est visible et en ligne, et sur
 *   le bouton « Envoyer maintenant ». Jamais par le service worker.
 * - Envoi : registre par genre (`executeurs.ts`) ; genre inconnu = abandon signalé, jamais perdu.
 */
import { useEffect, useSyncExternalStore } from "react";
import { ajouter, fileVide, oublierAbandon, phraseAttente, resume, vider, type ElementFile, type FileAttente, type ResultatAjout } from "@/lib/hors-ligne/file";
import { baseExiste, depotIndexedDb, supprimerBase, type DepotNavigateur } from "@/lib/hors-ligne/idb";
import { BASE_TERRAIN, ID_CLIENT_RE, NOM_FILE_TERRAIN, executeurDuRegistre, nouvelIdClient } from "@/lib/hors-ligne/terrain";
import { demanderPersistance } from "@/components/pap/terrain/stockage-local";
import { useAuReveil, useEnLigne } from "@/components/pap/terrain/hooks";
import { EXECUTEURS_TERRAIN } from "./executeurs";
import { confirmer } from "@/components/ui/confirmation";

interface EtatFile {
  file: FileAttente<unknown>;
  envoiEnCours: boolean;
  /** Heure (ms) du dernier vidage qui a tout envoyé : le bandeau dit « Tout est envoyé » quelques secondes. */
  toutEnvoyeLe: number | null;
  /** Faux = IndexedDB refusée : la file vit en mémoire et se perd si la page se ferme. */
  persistant: boolean;
}

const ETAT_INITIAL: EtatFile = { file: fileVide<unknown>(), envoiEnCours: false, toutEnvoyeLe: null, persistant: true };
let etat: EtatFile = ETAT_INITIAL;
const abonnes = new Set<() => void>();
function publier(maj: Partial<EtatFile>) {
  etat = { ...etat, ...maj };
  for (const f of abonnes) f();
}
function abonner(f: () => void) {
  abonnes.add(f);
  return () => { abonnes.delete(f); };
}

let depot: DepotNavigateur<unknown> | null = null;
function depotTerrain(): DepotNavigateur<unknown> {
  depot ??= depotIndexedDb<unknown>(NOM_FILE_TERRAIN, BASE_TERRAIN);
  return depot;
}
/** Rien n'a jamais été mis en file sur cet appareil : on ne crée pas la base pour rien (lecture seulement). */
async function jamaisUtilisee(): Promise<boolean> {
  return depot === null && (await baseExiste(BASE_TERRAIN)) === false;
}

async function relire(): Promise<void> {
  if (typeof window === "undefined" || (await jamaisUtilisee())) return;
  try {
    const d = depotTerrain();
    publier({ file: await d.lire(), persistant: d.persistant() });
  } catch { /* lecture impossible : l'état reste */ }
}

let vidageEnCours = false;
let encore = false;

/** Envoie ce qui est prêt, dans l'ordre (un seul vidage à la fois pour toute la page). */
export async function viderFileTerrain(): Promise<void> {
  if (typeof window === "undefined") return;
  if (vidageEnCours) { encore = true; return; }
  vidageEnCours = true;
  try {
    if (!navigator.onLine || (await jamaisUtilisee())) { await relire(); return; }
    const d = depotTerrain();
    const executer = executeurDuRegistre(EXECUTEURS_TERRAIN);
    let envoyes = 0;
    publier({ envoiEnCours: true });
    try {
      do {
        encore = false;
        const r = await vider(d, executer, () => Date.now());
        envoyes += r.envoyes;
        if (r.horsLigne) break;
      } while (encore);
    } catch { /* stockage indisponible : au prochain essai */ }
    const file = await d.lire().catch(() => etat.file);
    publier({
      envoiEnCours: false,
      file,
      persistant: d.persistant(),
      toutEnvoyeLe: envoyes > 0 && file.elements.length === 0 ? Date.now() : etat.toutEnvoyeLe,
    });
  } finally {
    vidageEnCours = false;
    if (etat.envoiEnCours) publier({ envoiEnCours: false });
  }
}

let persistanceDemandee = false;

/**
 * Garde un envoi dans le téléphone, puis tente de l'envoyer. La clé de l'élément EST son idClient (fourni, ou créé
 * ici) : le module le met dans sa charge envoyée au serveur. Résultat « pleine » = refusé (file pleine ou stockage
 * indisponible) : le module doit le dire à l'employé, rien n'a été gardé.
 */
export async function mettreEnFileTerrain<T>(x: { genre: string; charge: T; idClient?: string }): Promise<{ resultat: ResultatAjout; idClient: string }> {
  const idClient = x.idClient ?? nouvelIdClient();
  if (!ID_CLIENT_RE.test(idClient)) throw new Error("idClient invalide (8 à 64 lettres, chiffres ou tirets).");
  if (typeof window === "undefined") return { resultat: "pleine", idClient };
  let resultat: ResultatAjout = "pleine";
  try {
    const d = depotTerrain();
    const file = await d.maj((f) => {
      const r = ajouter<unknown>(f, { cle: idClient, genre: x.genre, charge: x.charge }, Date.now());
      resultat = r.resultat;
      return r.file;
    });
    publier({ file, persistant: d.persistant() });
  } catch {
    return { resultat: "pleine", idClient };
  }
  // Premier ajout de la visite : demander au navigateur de ne pas vider nos données (iOS : appli installée seulement).
  if (!persistanceDemandee) { persistanceDemandee = true; void demanderPersistance(); }
  void viderFileTerrain();
  return { resultat, idClient };
}

/** Abandon renvoyé volontairement (« Réessayer ») : repart à neuf, à sa place en fin de file. */
export async function reessayerAbandon(cle: string): Promise<void> {
  const a = etat.file.abandonnes.find((e) => e.cle === cle);
  if (!a || (await jamaisUtilisee())) return;
  const d = depotTerrain();
  publier({ file: await d.maj((f) => ajouter<unknown>(f, { cle: a.cle, genre: a.genre, charge: a.charge }, Date.now()).file) });
  void viderFileTerrain();
}

/** Abandon écarté par l'employé (il a pris connaissance du refus) : l'élément est effacé du téléphone. */
export async function ecarterAbandon(cle: string): Promise<void> {
  if (await jamaisUtilisee()) return;
  const d = depotTerrain();
  publier({ file: await d.maj((f) => oublierAbandon(f, cle)) });
}

/**
 * Efface la file du terrain (déconnexion, changement d'employé ; Loi 25). REFUSE tant qu'un envoi attend, sauf
 * `forcer` (l'employé a confirmé qu'il accepte de les perdre).
 */
export async function effacerFileTerrain(forcer = false): Promise<{ efface: boolean; enAttente: number }> {
  await relire();
  const enAttente = etat.file.elements.length;
  if (enAttente > 0 && !forcer) return { efface: false, enAttente };
  depot = null;
  await supprimerBase(BASE_TERRAIN);
  publier({ ...ETAT_INITIAL, file: fileVide<unknown>() });
  return { efface: true, enAttente };
}

/**
 * À appeler AVANT de déconnecter un employé : jamais une file non vide effacée sans l'avertir. Tente d'abord
 * l'envoi ; s'il reste des envois, demande confirmation. Vrai = on peut se déconnecter (la file est effacée).
 */
export async function deconnexionPermise(): Promise<boolean> {
  await viderFileTerrain();
  const restants = resume(etat.file);
  if (restants.total > 0) {
    const ok = await confirmer(`${phraseAttente(restants.parGenre) || `${restants.total} envois`} pas encore partis. Se déconnecter quand même les effacera de ce téléphone. Continuer ?`);
    if (!ok) return false;
  }
  await effacerFileTerrain(true);
  return true;
}

const INTERVALLE_MS = 30_000;

export interface FileTerrain {
  enLigne: boolean;
  total: number;
  parGenre: Record<string, number>;
  abandonnes: ElementFile<unknown>[];
  envoiEnCours: boolean;
  persistant: boolean;
  toutEnvoyeLe: number | null;
  /** « 2 photos et 1 pointage » ; vide si rien n'attend. */
  phrase: string;
  mettreEnFile: typeof mettreEnFileTerrain;
  viderMaintenant: () => Promise<void>;
  reessayer: (cle: string) => Promise<void>;
  ecarter: (cle: string) => Promise<void>;
}

/** État de la file + relances (ouverture, premier plan, retour du réseau, 30 s). Plusieurs composants peuvent l'utiliser. */
export function useFileTerrain(): FileTerrain {
  const e = useSyncExternalStore(abonner, () => etat, () => ETAT_INITIAL);
  const enLigne = useEnLigne();

  useAuReveil(() => { void relire().then(() => viderFileTerrain()); });
  useEffect(() => {
    const t = setInterval(() => {
      if (navigator.onLine && document.visibilityState === "visible" && etat.file.elements.length > 0) void viderFileTerrain();
    }, INTERVALLE_MS);
    return () => clearInterval(t);
  }, []);

  const r = resume(e.file);
  return {
    enLigne,
    total: r.total,
    parGenre: r.parGenre,
    abandonnes: e.file.abandonnes,
    envoiEnCours: e.envoiEnCours,
    persistant: e.persistant,
    toutEnvoyeLe: e.toutEnvoyeLe,
    phrase: phraseAttente(r.parGenre),
    mettreEnFile: mettreEnFileTerrain,
    viderMaintenant: viderFileTerrain,
    reessayer: reessayerAbandon,
    ecarter: ecarterAbandon,
  };
}
