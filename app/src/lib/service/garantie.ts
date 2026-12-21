/**
 * Après-vente : garantie qui s'applique à une demande de service, choisie parmi les contrats signés du client
 * (lib/contrat/lecture.ts → garantiesActives). Code pur (choisirGarantie) + lecture (detecterGarantie).
 */
import { garantiesActives } from "@/lib/contrat/lecture";

export type EtatLigne = "EN_VIGUEUR" | "EN_ATTENTE_FIN_TRAVAUX" | "EXPIREE" | "AUCUNE";
export interface ContratGaranties {
  quoteId: string;
  numero: string | null;
  projectId: string | null;
  projet: string | null;
  signeLe: string | null;
  finDesTravaux: string | null;
  garanties: { travaux: string; dureeMois: number; expiration: string | null; visitesMax: number; etat: string }[];
}
export type VerdictGarantie = "SOUS_GARANTIE" | "HORS_GARANTIE" | "A_EVALUER";
export interface GarantieChoisie {
  verdict: VerdictGarantie;
  /** Phrase pour l'équipe (« Sous garantie jusqu'au 2027-11-30 : pavé uni »). */
  explication: string;
  quoteId: string | null;
  numero: string | null;
  projectId: string | null;
  ligne: string | null;
  expireLe: string | null;
  visitesMax: number | null;
  /** Toutes les lignes du contrat retenu, pour l'affichage. */
  lignes: ContratGaranties["garanties"];
}

const AUCUNE: GarantieChoisie = { verdict: "A_EVALUER", explication: "Aucun contrat signé avec garantie pour ce client : à évaluer.", quoteId: null, numero: null, projectId: null, ligne: null, expireLe: null, visitesMax: null, lignes: [] };

/**
 * Contrat retenu : celui du projet visé s'il y en a un, sinon le plus récent qui a une garantie en vigueur, sinon le
 * plus récent. Verdict : une ligne en vigueur → SOUS_GARANTIE (celle qui expire le plus tard) ; travaux pas encore
 * terminés → A_EVALUER (déficience de chantier plutôt que garantie) ; toutes expirées → HORS_GARANTIE.
 */
export function choisirGarantie(contrats: ContratGaranties[], projectId?: string | null, lignePreferee?: string | null): GarantieChoisie {
  const avecLignes = contrats.filter((c) => c.garanties.some((g) => g.etat !== "AUCUNE"));
  if (!avecLignes.length) return AUCUNE;
  const parSignature = [...avecLignes].sort((a, b) => (b.signeLe ?? "").localeCompare(a.signeLe ?? ""));
  const c =
    (projectId ? parSignature.find((x) => x.projectId === projectId) : undefined) ??
    parSignature.find((x) => x.garanties.some((g) => g.etat === "EN_VIGUEUR")) ??
    parSignature[0];
  const base = { quoteId: c.quoteId, numero: c.numero, projectId: c.projectId, lignes: c.garanties };
  // J2 : la ligne du poste touché (fiche « installé ») passe en premier si elle est en vigueur
  const enVigueur = c.garanties.filter((g) => g.etat === "EN_VIGUEUR").sort((a, b) => Number(b.travaux === lignePreferee) - Number(a.travaux === lignePreferee) || (b.expiration ?? "").localeCompare(a.expiration ?? ""));
  if (enVigueur.length) {
    const g = enVigueur[0];
    return { ...base, verdict: "SOUS_GARANTIE", explication: `Sous garantie jusqu'au ${g.expiration} : ${g.travaux}${enVigueur.length > 1 ? ` (+${enVigueur.length - 1} autre${enVigueur.length > 2 ? "s" : ""} ligne${enVigueur.length > 2 ? "s" : ""} en vigueur)` : ""}.`, ligne: g.travaux, expireLe: g.expiration, visitesMax: g.visitesMax };
  }
  if (c.garanties.some((g) => g.etat === "EN_ATTENTE_FIN_TRAVAUX")) {
    return { ...base, verdict: "A_EVALUER", explication: `Travaux pas encore terminés (${c.projet ?? c.numero ?? "projet"}) : la garantie commencera à la fin des travaux ; plutôt une déficience de chantier.`, ligne: null, expireLe: null, visitesMax: null };
  }
  const derniere = [...c.garanties].filter((g) => g.expiration).sort((a, b) => (b.expiration ?? "").localeCompare(a.expiration ?? ""))[0];
  return { ...base, verdict: "HORS_GARANTIE", explication: derniere ? `Garantie expirée le ${derniere.expiration} (${derniere.travaux}).` : "Aucune garantie en vigueur.", ligne: derniere?.travaux ?? null, expireLe: derniere?.expiration ?? null, visitesMax: derniere?.visitesMax ?? null };
}

/** Garantie d'un client (et éventuellement d'un projet) à partir de ses contrats signés. */
export async function detecterGarantie(clientId: string, projectId?: string | null, lignePreferee?: string | null): Promise<GarantieChoisie> {
  const contrats = await garantiesActives({ clientId, seulementEnVigueur: false });
  return choisirGarantie(contrats as ContratGaranties[], projectId, lignePreferee);
}
