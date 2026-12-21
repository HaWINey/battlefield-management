/**
 * Relevés du compteur (heures moteur et / ou km) d'un véhicule ou d'une machine (L9-04, 2026-12-22). Logique PURE.
 * - Un relevé plus récent que le dernier connu met à jour le compteur du véhicule.
 * - Un relevé qui RECULE (moins d'heures / de km que le dernier connu, ou daté d'avant avec plus d'heures) est refusé,
 *   sauf pour SUPERADMIN / ADMIN avec un motif : c'est alors une correction, qui remplace le compteur.
 */
export const SOURCES_RELEVE = ["QR", "FEUILLE", "PLEIN", "INSPECTION", "MANUEL", "ENTRETIEN"] as const;
export type SourceReleve = (typeof SOURCES_RELEVE)[number];

/** Clé de l'intervalle « entretien aux N heures » dans la surcharge d'un véhicule (`Vehicle.intervallesEntretien`). */
export const CLE_INTERVALLE_HEURES = "moteur_heures";

/** Plafond de vraisemblance (une machine ne dépasse pas 100 000 h ; un camion 2 000 000 km). */
const MAX_HEURES = 100_000;
const MAX_KM = 2_000_000;

export interface EtatCompteur {
  heures: number | null;
  heuresLe: Date | null;
  km: number | null;
}

export interface NouveauReleve {
  date: Date;
  heures?: number | null;
  km?: number | null;
}

export type VerdictReleve =
  | { ok: true; heures: number | null; km: number | null; majHeures: boolean; majKm: boolean; correction: boolean }
  | { ok: false; error: string };

const fmt = (n: number) => n.toLocaleString("fr-CA", { maximumFractionDigits: 1 });

export function verifierReleve(etat: EtatCompteur, r: NouveauReleve, opts: { admin: boolean; motif?: string | null }): VerdictReleve {
  const heures = r.heures == null ? null : Math.round(r.heures * 10) / 10;
  const km = r.km == null ? null : Math.round(r.km);
  if (heures == null && km == null) return { ok: false, error: "Indique les heures au compteur ou le kilométrage." };
  if (heures != null && (!Number.isFinite(heures) || heures < 0 || heures > MAX_HEURES)) return { ok: false, error: "Heures au compteur invalides." };
  if (km != null && (!Number.isFinite(km) || km < 0 || km > MAX_KM)) return { ok: false, error: "Kilométrage invalide." };
  if (Number.isNaN(r.date.getTime())) return { ok: false, error: "Date du relevé invalide." };

  const plusRecent = etat.heuresLe == null || r.date.getTime() >= etat.heuresLe.getTime();
  const reculeHeures =
    heures != null && etat.heures != null && ((plusRecent && heures < etat.heures) || (!plusRecent && heures > etat.heures));
  const reculeKm = km != null && etat.km != null && km < etat.km;
  const recule = reculeHeures || reculeKm;
  const motif = opts.motif?.trim() ?? "";

  if (recule) {
    const dernier = reculeHeures ? `${fmt(etat.heures!)} h` : `${fmt(etat.km!)} km`;
    if (!opts.admin) return { ok: false, error: `Le compteur ne peut pas reculer (dernier relevé : ${dernier}). Un administrateur peut corriger avec un motif.` };
    if (!motif) return { ok: false, error: `Le compteur recule (dernier relevé : ${dernier}) : indique le motif de la correction.` };
  }
  return {
    ok: true,
    heures,
    km,
    majHeures: heures != null && (recule || plusRecent),
    majKm: km != null && (recule || etat.km == null || km > etat.km),
    correction: recule,
  };
}
