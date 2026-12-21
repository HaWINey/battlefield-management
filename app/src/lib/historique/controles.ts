import { TPS_RATE, TVQ_RATE } from "@/lib/taxes";
/**
 * Contrôles en code d'une pièce extraite (§2.3) — jamais par l'IA. Chaque échec devient une ALERTE de révision,
 * pas un rejet. Utilisé par la lecture des tableurs (H1) et par l'extraction IA (H2). Module PUR.
 */

export interface LigneControlee { quantite: number | null; prixUnitaire: number | null; montant: number | null }
export interface TotauxControles { sousTotal: number | null; tps: number | null; tvq: number | null; total: number | null; date?: Date | null }
export interface Alerte { code: string; message: string }

const TPS = TPS_RATE;
const TVQ = TVQ_RATE;
const ecartOk = (a: number, b: number) => Math.abs(a - b) <= Math.max(1, Math.abs(b) * 0.005);
const arg = (n: number) => n.toLocaleString("fr-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function controlerPiece(lignes: LigneControlee[], t: TotauxControles, maintenant = new Date()): Alerte[] {
  const alertes: Alerte[] = [];
  const montants = lignes.map((l) => l.montant).filter((m): m is number => m !== null);
  const somme = Math.round(montants.reduce((s, m) => s + m, 0) * 100) / 100;
  if (t.sousTotal !== null && montants.length > 0 && !ecartOk(somme, t.sousTotal)) {
    alertes.push({ code: "SOMME_LIGNES", message: `La somme des lignes (${arg(somme)} $) ne balance pas avec le sous-total (${arg(t.sousTotal)} $).` });
  }
  lignes.forEach((l, i) => {
    if (l.quantite !== null && l.prixUnitaire !== null && l.montant !== null && !ecartOk(l.quantite * l.prixUnitaire, l.montant)) {
      alertes.push({ code: "LIGNE_QTE_PRIX", message: `Ligne ${i + 1} : quantité × prix unitaire (${arg(l.quantite * l.prixUnitaire)} $) ≠ montant (${arg(l.montant)} $).` });
    }
    if (l.montant !== null && l.montant < 0) alertes.push({ code: "MONTANT_NEGATIF", message: `Ligne ${i + 1} : montant négatif (escompte ?).` });
  });
  const base = t.sousTotal ?? (montants.length ? somme : null);
  if (base !== null && t.tps !== null && !ecartOk(base * TPS, t.tps)) alertes.push({ code: "TPS", message: `TPS (${arg(t.tps)} $) ≠ 5 % du sous-total (${arg(base * TPS)} $).` });
  if (base !== null && t.tvq !== null && !ecartOk(base * TVQ, t.tvq)) alertes.push({ code: "TVQ", message: `TVQ (${arg(t.tvq)} $) ≠ 9,975 % du sous-total (${arg(base * TVQ)} $).` });
  if (base !== null && t.total !== null && (t.tps !== null || t.tvq !== null) && !ecartOk(base + (t.tps ?? 0) + (t.tvq ?? 0), t.total)) {
    alertes.push({ code: "TOTAL", message: `Sous-total + taxes ≠ total (${arg(t.total)} $).` });
  }
  if (t.date) {
    if (t.date.getTime() > maintenant.getTime() + 86_400_000) alertes.push({ code: "DATE_FUTURE", message: "Date dans le futur." });
    else if (t.date.getUTCFullYear() < 2000) alertes.push({ code: "DATE_ANCIENNE", message: "Date avant 2000." });
  }
  return alertes;
}
