/**
 * Plan 18 (docs/plan/18-porte-a-porte.md, T2.1 à T2.14, contrat D → E) — ce que l'appli vendeur demande au CRM.
 * L'interface est INJECTÉE dans <AppliTerrain> : `apiReseau()` (vraies routes /api/pap/** et actions pap.terrain.*)
 * en production, une API simulée dans les essais Playwright. Types importés du cœur (import type seulement).
 */
import type { EntreeCognage } from "@/lib/pap/cognage";
import type { FichePorte, FiltreCible } from "@/lib/pap/portes";
import type { MaJournee } from "@/lib/pap/equipe";
import type { EntreeLeadPorte } from "@/lib/pap/lead";
import type { CreneauPap, EntreeRdv } from "@/lib/pap/rdv";
import type { ResumeQuart } from "@/lib/pap/quart";
import type { ElementCarte, ZoneCarte } from "@/lib/pap/carte/types";
import type { ReponseLot } from "./file-envoi";
import { commencerQuartAction, creerLeadPorteAction, creneauxRdvAction, deplacerPorteAction, reserverRdvAction, terminerQuartAction } from "@/server/pap/terrain";

export type { FichePorte, MaJournee, CreneauPap, ResumeQuart, EntreeCognage, FiltreCible };

export type Res<T> = ({ ok: true } & T) | { ok: false; error: string };

export interface DoublonLead { type: "LEAD" | "CLIENT"; id: string; par: "telephone" | "courriel" | "adresse"; titre: string }

export interface ApiTerrain {
  points(zone: ZoneCarte, zoom: number, filtre: FiltreCible, signal: AbortSignal): Promise<ElementCarte[]>;
  fiche(id: string): Promise<FichePorte | null>;
  voirRole(id: string): Promise<{ url: string; direct: boolean; adresseACopier: string } | { error: string }>;
  cognages(entrees: EntreeCognage[]): Promise<ReponseLot>;
  positions(p: { lat: number; lng: number; precisionM?: number | null; at?: string | null }[]): Promise<boolean>;
  maJournee(): Promise<MaJournee>;
  creerLead(e: EntreeLeadPorte): Promise<Res<{ id: string; nouveau: boolean; doublon: DoublonLead | null; avertissement: string | null }>>;
  creneaux(leadId: string): Promise<Res<{ creneaux: CreneauPap[] }>>;
  reserverRdv(e: EntreeRdv): Promise<Res<{ id: string; debut: string; texto: "envoye" | "reporte" | "aucun" }>>;
  commencerQuart(o: { territoireId?: string | null; lat?: number | null; lng?: number | null }): Promise<Res<{ id: string; debut: string; deja: boolean }>>;
  terminerQuart(o: { lat?: number | null; lng?: number | null }): Promise<Res<{ resume: ResumeQuart }>>;
  /** Photo du terrain jointe à un de SES leads (POST /api/pap/photos). */
  envoyerPhoto(leadId: string, photo: Blob, nom: string): Promise<Res<{ id: string }>>;
  /**
   * Déplacer l'épingle d'une porte (T2.4). TODO(integration D) : aucun service du cœur ne corrige la position d'une
   * porte existante (Porte.positionCorrigee n'est posé qu'à la création d'une porte manuelle). En attendant, refus.
   */
  deplacerPorte(porteId: string, lat: number, lng: number): Promise<Res<object>>;
  /** URL de la photo réduite d'un chantier « Près d'ici » (GET /api/pap/photos/<id>). */
  urlPhoto(documentId: string): string;
}

/** Erreur réseau (hors ligne) : à distinguer d'un refus du serveur. */
export class HorsLigne extends Error {
  constructor(m = "Hors ligne") { super(m); this.name = "HorsLigne"; }
}

async function json<T>(url: string, init: RequestInit = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(url, { credentials: "same-origin", cache: "no-store", ...init, headers: { ...(init.body && typeof init.body === "string" ? { "content-type": "application/json" } : {}), ...(init.headers ?? {}) } });
  } catch (e) {
    if ((e as Error)?.name === "AbortError") throw e;
    throw new HorsLigne();
  }
  if (r.status === 401) throw new Error("Session expirée : reconnectez-vous.");
  const corps = await r.json().catch(() => null);
  if (!r.ok) throw new Error((corps as { error?: string } | null)?.error ?? `Erreur ${r.status}`);
  return corps as T;
}

const parametres = (o: Record<string, string | number | undefined | null>) =>
  new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== "").map(([k, v]) => [k, String(v)])).toString();

/** Une action serveur jetée par le réseau (hors ligne) → HorsLigne. */
async function action<T>(f: () => Promise<T>): Promise<T> {
  try {
    return await f();
  } catch (e) {
    if (typeof navigator !== "undefined" && navigator.onLine === false) throw new HorsLigne();
    throw e;
  }
}

/** API réelle (routes /api/pap/** et actions serveur pap.terrain.*).  */
export function apiReseau(): ApiTerrain {
  return {
    async points(zone, zoom, filtre, signal) {
      const r = await json<{ points: ElementCarte[] }>(`/api/pap/portes?${parametres({ ...zone, zoom: Math.round(zoom), ...filtre })}`, { signal });
      return r.points;
    },
    async fiche(id) {
      try {
        return await json<FichePorte>(`/api/pap/porte/${encodeURIComponent(id)}`);
      } catch (e) {
        if (e instanceof HorsLigne) throw e;
        return null;
      }
    },
    async voirRole(id) {
      try {
        return await json(`/api/pap/porte/${encodeURIComponent(id)}/voir-role`, { method: "POST" });
      } catch (e) {
        return { error: (e as Error).message };
      }
    },
    cognages: (entrees) => json<ReponseLot>("/api/pap/cognages", { method: "POST", body: JSON.stringify({ cognages: entrees }) }),
    async positions(p) {
      try {
        await json("/api/pap/positions", { method: "POST", body: JSON.stringify({ positions: p }) });
        return true;
      } catch {
        return false;
      }
    },
    maJournee: () => json<MaJournee>("/api/pap/ma-journee"),
    creerLead: (e) => action(async () => creerLeadPorteAction(e) as never),
    creneaux: (leadId) => action(async () => creneauxRdvAction(leadId, { nombre: 6 }) as never),
    reserverRdv: (e) => action(async () => reserverRdvAction(e) as never),
    commencerQuart: (o) => action(async () => commencerQuartAction(o) as never),
    terminerQuart: (o) => action(async () => terminerQuartAction(o) as never),
    async envoyerPhoto(leadId, photo, nom) {
      const f = new FormData();
      f.set("leadId", leadId);
      f.set("photo", photo, nom);
      try {
        const r = await json<{ id: string }>("/api/pap/photos", { method: "POST", body: f });
        return { ok: true, id: r.id };
      } catch (e) {
        return { ok: false, error: (e as Error).message };
      }
    },
    deplacerPorte: (porteId, lat, lng) => action(async () => deplacerPorteAction(porteId, lat, lng) as never),
    urlPhoto: (id) => `/api/pap/photos/${encodeURIComponent(id)}`,
  };
}
