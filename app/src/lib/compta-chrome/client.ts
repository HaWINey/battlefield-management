/**
 * Client du service « compta-chrome » du poste local (plan 20) : Claude Code + le profil Chrome « Exemple-Compta », où l'admin est
 * connecté au portail bancaire, au portail de paie et à Revenu Québec. Le CRM ne stocke AUCUN mot de passe : les sessions vivent
 * dans ce profil. Chaque appel exige d'abord exigerResponsableFinances() (lib/finances-privees/verrou.ts) chez l'appelant ;
 * le service refuse lui-même toute autre organisation (en-tête x-organisation).
 */
import { journal } from "@/lib/journal";
import { config } from "@/lib/finances-privees/verrou";
import { partiesQuebec } from "@/lib/fuseau-quebec";

export type EtatSession = "connecte" | "expiree" | "inconnu";
export type Site = "accesd" | "employeurd" | "revenuquebec";
export const SITES: Record<Site, string> = { accesd: "Portail bancaire", employeurd: "Portail de paie", revenuquebec: "Revenu Québec (Mon dossier)" };

export interface EtatService {
  ok: boolean;
  /** Chrome du profil dédié joignable par le service. */
  chrome?: boolean;
  /** Par site du poste local (accesd, bnc, employeurd, revenuquebec…). */
  sessions?: Partial<Record<string, { etat: EtatSession; verifieLe?: string; detail?: string }>>;
  version?: string;
  error?: string;
}

export function serviceConfigure(): boolean {
  return !!(process.env.COMPTA_CHROME_URL && process.env.COMPTA_CHROME_API_KEY);
}

async function appeler<T>(chemin: string, init: { method?: "GET" | "POST"; body?: unknown; timeoutMs?: number } = {}): Promise<T | { ok: false; error: string }> {
  const url = process.env.COMPTA_CHROME_URL;
  const cle = process.env.COMPTA_CHROME_API_KEY;
  if (!url || !cle) return { ok: false, error: "Service du poste local non configuré (COMPTA_CHROME_URL / COMPTA_CHROME_API_KEY)." };
  try {
    const r = await fetch(new URL(chemin, url), {
      method: init.method ?? "GET",
      headers: { "x-api-key": cle, "x-organisation": config().orgId, "content-type": "application/json" },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(init.timeoutMs ?? 15_000),
      cache: "no-store",
    });
    const j = (await r.json().catch(() => null)) as T | null;
    if (!r.ok || !j) {
      // L2B-44 : la raison du refus (corps JSON du poste local) est gardée, journalisée et renvoyée ; `session` aussi.
      const corps = (j ?? {}) as { error?: unknown; message?: unknown };
      const brute = typeof corps.error === "string" ? corps.error : typeof corps.message === "string" ? corps.message : "";
      const raison = masquer(brute);
      const error = `Service du poste local (HTTP ${r.status})${raison ? ` : ${raison}` : ""}`;
      avertirUneFoisParJour(`${chemin}|${r.status}|${raison}`, `[compta-chrome] ${chemin} refusé : ${error}`);
      return { ...(j ?? {}), ok: false, error } as { ok: false; error: string };
    }
    return j;
  } catch (e) {
    avertirUneFoisParJour(`${chemin}|exception|${(e as Error)?.name}`, `[compta-chrome] ${chemin} : appel échoué`, e);
    return { ok: false, error: "Service du poste local injoignable (portable éteint ou service arrêté)." };
  }
}

/**
 * Aucun numéro de compte ni montant dans un journal ou un message (le poste local peut citer un folio dans une erreur) :
 * toute suite de 4 chiffres ou plus (espaces, points, tirets compris) est masquée. Longueur bornée.
 */
export function masquer(texte: string): string {
  return texte.replace(/\d[\d\s.,-]{2,}\d/g, "•••").slice(0, 160).trim();
}

/** Même refus, même jour (heure de Québec) : un seul avertissement au journal, pas un par essai (mémoire du processus). */
const dejaJournalise = new Map<string, string>();
function avertirUneFoisParJour(cle: string, message: string, detail?: unknown): void {
  const q = partiesQuebec(new Date());
  const jour = `${q.annee}-${q.mois}-${q.jour}`;
  if (dejaJournalise.get(cle) === jour) return;
  if (dejaJournalise.size > 200) dejaJournalise.clear();
  dejaJournalise.set(cle, jour);
  if (detail === undefined) journal.warn(message);
  else journal.warn(message, detail);
}

/** État rapide (ne navigue pas) : dernier état connu des sessions. `timeoutMs` court pour un affichage de page. */
export const etatService = (timeoutMs?: number) => appeler<EtatService>("/sante", { timeoutMs });

/** Ouvre chaque site dans le profil dédié et regarde si la session est encore ouverte (lecture seule, ~1 min). */
export const verifierSessions = () => appeler<EtatService>("/sessions/verifier", { method: "POST", body: {}, timeoutMs: 120_000 });

export interface TxBanque {
  refBanque: string;
  date: string; // ISO (AAAA-MM-JJ)
  description: string;
  montant: number; // signé
}
export interface CompteTelecharge {
  refExterne: string; // folio dans le portail
  nom?: string;
  solde?: number;
  transactions: TxBanque[];
}
export interface ReponseTelechargement {
  ok: boolean;
  session?: EtatSession; // si "expiree" : le CRM alerte l'admin de rouvrir la session
  comptes?: CompteTelecharge[];
  error?: string;
}

/**
 * Télécharge les transactions d'une banque (lecture seule) depuis `depuis` (AAAA-MM-JJ). Lecture dans la session
 * déjà ouverte par l'admin ; si elle a expiré, renvoie session="expiree" sans rien tenter d'autre.
 */
export async function telechargerTransactions(site: Site, depuis?: string): Promise<ReponseTelechargement> {
  const r = await appeler<ReponseTelechargement>("/transactions/telecharger", { method: "POST", body: { site, depuis }, timeoutMs: 180_000 });
  if (r.ok || ("session" in r && r.session)) return r;
  // L2B-44 : un refus sans `session` (ex. HTTP 409, service occupé) cachait une session expirée. Le dernier état connu
  // du poste local (/sante, ne navigue pas) le dit : session="expiree" → l'import alerte l'admin (une fois par jour, import.ts).
  const sante = await etatService(10_000);
  const etat = "sessions" in sante ? sante.sessions?.[site]?.etat : undefined;
  return etat === "expiree" ? { ...r, ok: false, session: "expiree" } : r;
}

// ─── Plan 20 phase 2c : opérations bancaires (virement Interac, paiement de facture, virement vers une carte de l'entreprise) ───
export type TypeOperation = "interac" | "facture" | "virement";
/** Nom de la demande d'approbation (préfixe « action: » du pont MCP + action exécutée après l'approbation de l'admin). */
export const OUTIL_OPERATION = "action:comptabilite.executerOperationBancaire";
export interface OperationBancaire {
  type: TypeOperation;
  montant: number;
  /** Interac : nom du destinataire DÉJÀ inscrit dans le portail bancaire. */
  destinataire?: string;
  /** Facture : fournisseur déjà inscrit (ex. « Revenu Québec »), + numéro de référence facultatif. */
  fournisseur?: string;
  reference?: string;
  /** Virement entre comptes : identifiant d'une carte de l'entreprise (BANQUE_VIREMENT_CIBLES). */
  vers?: string;
  message?: string;
  note?: string;
  /** Interac sans dépôt automatique : question et réponse de sécurité. */
  question?: string;
  reponse?: string;
}
export interface Beneficiaires { ok: true; interac: string[]; fournisseurs: string[]; virements: { cle: string; libelle: string }[]; provenance: string }
export interface ResultatOperation { ok: boolean; confirmation?: string | null; resume?: string; revision?: string; capture?: string | null; error?: string; session?: string }

/** Bénéficiaires déjà inscrits dans le portail bancaire (lecture seule, ~20 s). */
export const lireBeneficiaires = () => appeler<Beneficiaires>("/operations/beneficiaires", { method: "POST", body: {}, timeoutMs: 150_000 });

/** Exécute UNE opération APPROUVÉE ; `ref` = id de l'approbation (le poste local refuse une 2e exécution de la même ref). */
export const executerOperationPosteLocal = (ref: string, op: OperationBancaire) =>
  appeler<ResultatOperation>("/operations/executer", { method: "POST", body: { ...op, ref }, timeoutMs: 240_000 });
