/**
 * Outils du pointage côté téléphone / tablette (L2B-30, 34, 35) : choix du chantier présélectionné, délai et message
 * d'échec quand le réseau coupe, heure du toucher, envoi de la photo réduite. Module neutre (pas de « use client ») :
 * importable par les composants clients et par les tests. La file hors ligne viendra au lot 5.
 */
import { reduireEnJpeg } from "@/components/configurateur/galerie-client";

/** Au-delà, on rend le bouton : le réseau du chantier ne répond pas. */
export const DELAI_POINTAGE_MS = 25_000;

/**
 * Chantier présélectionné (L2B-34) : celui du programme du jour de la personne, sinon le dernier chantier pointé,
 * sinon rien (« Choisir le chantier »). Un id absent de la liste (projet fermé depuis) est ignoré.
 */
export function choisirChantierInitial(
  projets: { id: string }[],
  o: { duJour?: string | null; dernier?: string | null },
): string {
  const existe = (id: string | null | undefined): id is string => !!id && projets.some((p) => p.id === id);
  if (existe(o.duJour)) return o.duJour;
  if (existe(o.dernier)) return o.dernier;
  return "";
}

export class DelaiDepasse extends Error {
  constructor() {
    super("délai dépassé");
    this.name = "DelaiDepasse";
  }
}

/** Rejette avec DelaiDepasse si la promesse ne répond pas à temps (la requête partie n'est pas annulée). */
export function avecDelai<T>(p: Promise<T>, ms: number = DELAI_POINTAGE_MS): Promise<T> {
  return new Promise<T>((ok, ko) => {
    const t = setTimeout(() => ko(new DelaiDepasse()), ms);
    p.then(
      (v) => { clearTimeout(t); ok(v); },
      (e) => { clearTimeout(t); ko(e); },
    );
  });
}

/** Message lisible d'un échec d'appel (exception : réseau coupé, délai, serveur injoignable). */
export function messageEchec(e: unknown, enLigne: boolean = true): string {
  if (!enLigne || e instanceof DelaiDepasse || e instanceof TypeError) return "Pas de réseau : réessaie.";
  return "Le serveur ne répond pas : réessaie.";
}

/**
 * Le serveur dit que le pointage demandé est déjà fait (un essai précédent est passé mais sa réponse s'est perdue) :
 * on rafraîchit l'écran au lieu d'afficher une erreur. Jamais de second pointage : c'est le serveur qui tranche.
 */
export function pointageDejaFait(erreur: string | undefined | null): boolean {
  return !!erreur && /déjà poinçonné|aucun poinçon actif/i.test(erreur);
}

/** « 7 h 02 », heure de Québec. */
export function heureQuebec(d: Date): string {
  const t = d.toLocaleTimeString("fr-CA", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "America/Toronto" });
  const [h, m] = t.replace(/\s/g, "").split(/[:h]/);
  return `${Number(h)} h ${m}`;
}

export type EnvoiPhoto = { ok: true; nom: string } | { ok: false; erreur: string; reseau: boolean };

/**
 * Envoie la photo du pointage (L2B-35) : réduite en JPEG sur l'appareil quand le navigateur sait la lire (sinon
 * l'original part, HEIC d'iPhone compris : le serveur la réencode). Ne lève jamais : `reseau` dit si on peut réessayer.
 */
export async function envoyerPhotoPointage(fichier: File): Promise<EnvoiPhoto> {
  let corps: Blob = fichier;
  try {
    corps = await reduireEnJpeg(fichier);
  } catch {
    corps = fichier;
  }
  const fd = new FormData();
  fd.append("file", corps, corps === fichier ? fichier.name : "photo.jpg");
  let res: Response;
  try {
    res = await avecDelai(fetch("/api/timeclock/photo", { method: "POST", body: fd }));
  } catch (e) {
    return { ok: false, erreur: messageEchec(e, typeof navigator === "undefined" ? true : navigator.onLine), reseau: true };
  }
  const data = (await res.json().catch(() => null)) as { name?: string; error?: string } | null;
  if (!res.ok || !data?.name) {
    return { ok: false, erreur: data?.error ?? "Photo refusée.", reseau: res.status >= 500 };
  }
  return { ok: true, nom: data.name };
}
