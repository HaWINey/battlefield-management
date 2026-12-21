/**
 * Reçus du terrain (portail /m/recu) — logique PURE : limite de dépôts par jour, types de fichiers permis, et ce que
 * l'employé voit de SES dépôts (date, chantier, état). Jamais un montant, un fournisseur lu ni la comptabilité :
 * `depotsVisibles` ne recopie que des champs sûrs, quoi qu'on lui passe.
 */
import type { StatutRecuScan } from "./types";

/** Dépôts permis par personne et par jour de Québec. */
export const LIMITE_RECUS_PAR_JOUR = 20;

/** Photos ou PDF seulement. */
const EXTENSIONS_IMAGE = /\.(jpe?g|png|webp|heic|heif|gif)$/i;

/** Vrai pour une image ou un PDF (type MIME, sinon extension quand le téléphone n'envoie pas de type). */
export function fichierRecuPermis(type: string | null | undefined, nom: string | null | undefined): boolean {
  const t = (type ?? "").toLowerCase();
  if (t.startsWith("image/") || t === "application/pdf") return true;
  if (t && t !== "application/octet-stream") return false;
  const n = nom ?? "";
  return EXTENSIONS_IMAGE.test(n) || /\.pdf$/i.test(n);
}

/** Type MIME à garder : celui envoyé, sinon déduit de l'extension. */
export function typeRecu(type: string | null | undefined, nom: string | null | undefined): string {
  const t = (type ?? "").toLowerCase();
  if (t && t !== "application/octet-stream") return t;
  const n = (nom ?? "").toLowerCase();
  if (n.endsWith(".pdf")) return "application/pdf";
  if (n.endsWith(".png")) return "image/png";
  if (n.endsWith(".webp")) return "image/webp";
  if (n.endsWith(".heic") || n.endsWith(".heif")) return "image/heic";
  if (n.endsWith(".gif")) return "image/gif";
  return "image/jpeg";
}

/** Décision de la limite par jour pour `aDeposer` nouveaux reçus quand `dejaDeposes` sont faits aujourd'hui. */
export function verifierLimiteJour(dejaDeposes: number, aDeposer: number, limite = LIMITE_RECUS_PAR_JOUR): { ok: true; restants: number } | { ok: false; restants: number; message: string } {
  const restants = Math.max(0, limite - Math.max(0, dejaDeposes));
  if (aDeposer <= restants) return { ok: true, restants: restants - aDeposer };
  const message = restants === 0
    ? `Tu as déjà envoyé ${limite} reçus aujourd'hui (limite par jour). Garde les autres et envoie-les demain, ou donne-les au bureau.`
    : `Tu peux encore envoyer ${restants} reçu${restants > 1 ? "s" : ""} aujourd'hui (limite de ${limite} par jour). Retire des photos ou envoie le reste demain.`;
  return { ok: false, restants, message };
}

export type EtatDepotTerrain = "Reçu" | "Traité" | "Refusé";

/** État montré à l'employé : la lecture et ses erreurs restent l'affaire du bureau (« Reçu »). */
export function etatDepotTerrain(statut: string): EtatDepotTerrain {
  const s = statut as StatutRecuScan;
  if (s === "ENREGISTRE") return "Traité";
  if (s === "REJETE") return "Refusé";
  return "Reçu";
}

/** Ligne de la base (au moins ces champs ; tout autre champ est ignoré). */
export interface LigneDepotTerrain {
  id: string;
  creeLe: Date;
  statut: string;
  soumisParId: string | null;
  projetIndiqueId: string | null;
  noteTerrain: string | null;
  nomFichier: string | null;
}

/** Ce que l'employé voit d'un de ses dépôts. */
export interface DepotTerrain {
  id: string;
  /** ISO */
  creeLe: string;
  chantier: string | null;
  etat: EtatDepotTerrain;
  note: string | null;
  nomFichier: string | null;
}

/**
 * Dépôts de `userId` seulement (les autres sont écartés même s'ils sont passés), plus récents d'abord, réduits aux
 * champs sûrs. `chantiers` : nom des projets par identifiant.
 */
export function depotsVisibles(lignes: readonly LigneDepotTerrain[], userId: string, chantiers: ReadonlyMap<string, string>): DepotTerrain[] {
  return lignes
    .filter((l) => !!userId && l.soumisParId === userId)
    .sort((a, b) => b.creeLe.getTime() - a.creeLe.getTime())
    .map((l) => ({
      id: l.id,
      creeLe: l.creeLe.toISOString(),
      chantier: l.projetIndiqueId ? chantiers.get(l.projetIndiqueId) ?? "Chantier" : null,
      etat: etatDepotTerrain(l.statut),
      note: l.noteTerrain,
      nomFichier: l.nomFichier,
    }));
}

/** Note du terrain nettoyée (vide = null), 500 caractères au plus. */
export function noteTerrainPropre(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim().slice(0, 500);
  return t || null;
}
