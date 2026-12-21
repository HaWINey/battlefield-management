/**
 * Virements clients — forme du champ BankTransaction.rapprochementClient (JSON) et sa lecture tolérante. Module PUR.
 *
 *  proposition  : client et attendu(s) proposés au dernier passage (null = rien de plausible) ;
 *  ecartes      : attendus refusés par l'humain (« Ce n'est pas ça ») — jamais reproposés pour cette transaction ;
 *  confirmation : ce que l'humain (ou le passage, pour un dépôt SÛR) a confirmé ; une transaction confirmée n'est plus
 *                 candidate ;
 *  ia           : dernier avis de l'IA (mis en cache par jeu d'attendus plausibles : jamais deux appels pour la même question).
 */
import type { Niveau, TypeAttendu } from "./virements-score";

export interface RefAttendu {
  id: string;
  type: TypeAttendu;
  projectId: string | null;
  invoiceId: string | null;
  clientId: string;
  clientNom: string;
  libelle: string;
  montant: number;
}

export interface PropositionStockee {
  attendus: RefAttendu[];
  niveau: Niveau;
  raison: string;
  proposeLe: string;
  /** Choisi à la main (« Choisir un autre client / attendu »). */
  manuel?: boolean;
}

export interface ConfirmationStockee {
  attendus: RefAttendu[];
  le: string;
  /** true = dépôt SÛR marqué reçu par le passage automatique. */
  auto: boolean;
  par: string | null;
  /** Paiements enregistrés (factures) sur clic explicite. */
  paiements?: string[];
}

export interface AvisIaStocke {
  cle: string;
  attenduId: string | null;
  confiance: number;
  raison: string;
  le: string;
}

export interface RapprochementClient {
  proposition: PropositionStockee | null;
  ecartes: string[];
  ecarteLe?: string;
  confirmation: ConfirmationStockee | null;
  ia?: AvisIaStocke;
}

const NIVEAUX = new Set(["SUR", "PROBABLE", "INCERTAIN"]);
const TYPES = new Set(["DEPOT", "VERSEMENT", "FACTURE"]);

function ref(x: unknown): RefAttendu | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  if (typeof o.id !== "string" || !TYPES.has(String(o.type)) || typeof o.clientId !== "string") return null;
  return {
    id: o.id, type: o.type as TypeAttendu,
    projectId: typeof o.projectId === "string" ? o.projectId : null,
    invoiceId: typeof o.invoiceId === "string" ? o.invoiceId : null,
    clientId: o.clientId, clientNom: typeof o.clientNom === "string" ? o.clientNom : "",
    libelle: typeof o.libelle === "string" ? o.libelle : "", montant: Number(o.montant) || 0,
  };
}
const refs = (v: unknown) => (Array.isArray(v) ? v.map(ref).filter((r): r is RefAttendu => !!r) : []);

/** Lecture tolérante (champ absent ou abîmé → état vide). */
export function lireRapprochementClient(v: unknown): RapprochementClient {
  const o = v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  const p = o.proposition as Record<string, unknown> | null | undefined;
  const c = o.confirmation as Record<string, unknown> | null | undefined;
  const ia = o.ia as Record<string, unknown> | undefined;
  const proposition = p && typeof p === "object" && NIVEAUX.has(String(p.niveau)) && refs(p.attendus).length
    ? { attendus: refs(p.attendus), niveau: p.niveau as Niveau, raison: String(p.raison ?? ""), proposeLe: String(p.proposeLe ?? ""), ...(p.manuel ? { manuel: true } : {}) }
    : null;
  const confirmation = c && typeof c === "object" && typeof c.le === "string"
    ? { attendus: refs(c.attendus), le: c.le, auto: c.auto === true, par: typeof c.par === "string" ? c.par : null, ...(Array.isArray(c.paiements) ? { paiements: c.paiements.map(String) } : {}) }
    : null;
  return {
    proposition,
    ecartes: Array.isArray(o.ecartes) ? [...new Set(o.ecartes.map(String))] : [],
    ...(typeof o.ecarteLe === "string" ? { ecarteLe: o.ecarteLe } : {}),
    confirmation,
    ...(ia && typeof ia.cle === "string"
      ? { ia: { cle: ia.cle, attenduId: typeof ia.attenduId === "string" ? ia.attenduId : null, confiance: Number(ia.confiance) || 0, raison: String(ia.raison ?? ""), le: String(ia.le ?? "") } }
      : {}),
  };
}

/** Même proposition (mêmes attendus, même niveau) : rien à réécrire ni à annoncer. */
export function memeProposition(a: PropositionStockee | null, b: PropositionStockee | null): boolean {
  if (!a || !b) return a === b;
  const ids = (p: PropositionStockee) => p.attendus.map((x) => x.id).sort().join("+");
  return ids(a) === ids(b) && a.niveau === b.niveau;
}
