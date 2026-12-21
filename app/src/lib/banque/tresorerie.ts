/**
 * Plan 20 phase 2b : « Trésorerie en direct » — calculs PURS (testés, sans base) à partir des comptes reliés,
 * de leurs transactions, des factures fournisseurs à payer et des factures clients à recevoir.
 * Les montants sont des nombres en dollars (arrondis au cent à l'affichage).
 */
import type { CategorieBanque } from "./cataloguer";
import { aujourdhuiQuebec, partiesQuebec } from "@/lib/fuseau-quebec";

export interface CompteTreso {
  id: string;
  nom: string;
  glNumero: string;
  /** ACTIF = argent disponible (chèque, épargne) ; PASSIF = dette (carte de crédit, marge). */
  nature: "ACTIF" | "PASSIF";
  /** Solde lu sur le portail de la banque au dernier import (null = jamais lu). */
  soldeBanque: number | null;
  soldeLe: Date | null;
  /** Solde du compte GL au grand livre, sens naturel (actif : débit − crédit ; passif : crédit − débit). */
  soldeGL: number;
}

export interface TxTreso {
  bankAccountId: string;
  date: Date;
  montant: number; // signé : + entrée, − sortie
  categorie: string | null;
  contrepartie: string | null;
  description: string;
}

export interface Echeance {
  numero: string;
  tiers: string;
  du: number;
  /** Date d'échéance (sinon date de la pièce). */
  echeance: Date;
}

export interface Alerte {
  gravite: "critique" | "attention" | "info";
  type: "PREVISION_NEGATIVE" | "SOLDE_BAS" | "ECART_GL" | "DOUBLON" | "DEPENSE_INHABITUELLE" | "FRAIS_BANCAIRES" | "SOLDE_PERIME";
  message: string;
  bankAccountId?: string;
}

export interface Tresorerie {
  liquidites: number;
  dettes: number;
  comptes: (CompteTreso & { solde: number; ecart: number | null })[];
  mois: { entrees: number; sorties: number; net: number };
  depensesParCategorie: { categorie: string; total: number; nombre: number }[];
  prevision: { depart: number; encaissements: number; decaissements: number; fin: number; pointBas: number; pointBasLe: Date; jours: number };
  alertes: Alerte[];
}

export const SEUIL_SOLDE_BAS = 1000;
export const HORIZON_JOURS = 30;
/** Une sortie est inhabituelle si elle dépasse ce multiple de la médiane des sorties précédentes au même marchand. */
export const MULTIPLE_INHABITUEL = 3;
const JOUR = 86_400_000;

/** Mouvements entre comptes de l'entreprise : ni entrée ni sortie réelle (sinon comptés deux fois). */
const INTERNES: ReadonlySet<string> = new Set<CategorieBanque>(["TRANSFERT_INTERNE", "PAIEMENT_CARTE"]);

const cents = (n: number) => Math.round(n * 100) / 100;
// Mois et jour de QUÉBEC ; bornes en UTC (dates des transactions et pièces : midi ou minuit UTC de leur jour).
const debutMois = (d: Date) => { const q = partiesQuebec(d); return new Date(Date.UTC(q.annee, q.mois - 1, 1)); };
const cleContrepartie = (t: TxTreso) => (t.contrepartie ?? t.description).trim().toUpperCase();

function mediane(v: number[]): number {
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function calculerTresorerie(
  comptes: CompteTreso[],
  transactions: TxTreso[],
  aPayer: Echeance[],
  aRecevoir: Echeance[],
  maintenant = new Date(),
): Tresorerie {
  const alertes: Alerte[] = [];

  // ── Soldes : la banque fait foi quand elle a été lue ; sinon le grand livre.
  const lignes = comptes.map((c) => {
    const solde = c.soldeBanque ?? c.soldeGL;
    // Écart seulement pour l'argent disponible : le signe des soldes de carte/marge varie d'un portail à l'autre.
    const ecart = c.nature === "ACTIF" && c.soldeBanque !== null ? cents(c.soldeBanque - c.soldeGL) : null;
    return { ...c, solde: cents(solde), ecart };
  });
  const liquidites = cents(lignes.filter((c) => c.nature === "ACTIF").reduce((s, c) => s + c.solde, 0));
  const dettes = cents(lignes.filter((c) => c.nature === "PASSIF").reduce((s, c) => s + Math.abs(c.solde), 0));

  for (const c of lignes) {
    // Solde bas : seulement sur un solde LU à la banque (un compte GL neuf, sans solde d'ouverture, donnerait 0 $).
    if (c.nature === "ACTIF" && c.soldeBanque !== null && c.solde < SEUIL_SOLDE_BAS) {
      alertes.push({ gravite: c.solde < 0 ? "critique" : "attention", type: "SOLDE_BAS", bankAccountId: c.id, message: `${c.nom} : solde de ${c.solde.toFixed(2)} $ (sous ${SEUIL_SOLDE_BAS} $).` });
    }
    if (c.ecart !== null && Math.abs(c.ecart) >= 1) {
      alertes.push({ gravite: "attention", type: "ECART_GL", bankAccountId: c.id, message: `${c.nom} : la banque (${c.soldeBanque!.toFixed(2)} $) et le grand livre ${c.glNumero} (${c.soldeGL.toFixed(2)} $) diffèrent de ${c.ecart.toFixed(2)} $ — solde d'ouverture, transactions à classer ou écritures manquantes.` });
    }
    if (c.soldeLe && maintenant.getTime() - c.soldeLe.getTime() > 2 * JOUR) {
      alertes.push({ gravite: "info", type: "SOLDE_PERIME", bankAccountId: c.id, message: `${c.nom} : solde lu il y a ${Math.floor((maintenant.getTime() - c.soldeLe.getTime()) / JOUR)} jours (session bancaire à rouvrir ?).` });
    }
  }

  // ── Mois en cours : entrées / sorties réelles (hors mouvements internes).
  const dm = debutMois(maintenant);
  const finAujourdhui = new Date(`${aujourdhuiQuebec(maintenant)}T23:59:59.999Z`);
  const duMois = transactions.filter((t) => t.date >= dm && t.date <= finAujourdhui && !INTERNES.has(t.categorie ?? ""));
  const entrees = cents(duMois.filter((t) => t.montant > 0).reduce((s, t) => s + t.montant, 0));
  const sorties = cents(duMois.filter((t) => t.montant < 0).reduce((s, t) => s - t.montant, 0));

  const parCat = new Map<string, { total: number; nombre: number }>();
  for (const t of duMois.filter((x) => x.montant < 0)) {
    const k = t.categorie ?? "AUTRE";
    const v = parCat.get(k) ?? { total: 0, nombre: 0 };
    v.total += -t.montant;
    v.nombre += 1;
    parCat.set(k, v);
  }
  const depensesParCategorie = [...parCat].map(([categorie, v]) => ({ categorie, total: cents(v.total), nombre: v.nombre })).sort((a, b) => b.total - a.total);

  const frais = depensesParCategorie.find((d) => d.categorie === "FRAIS_BANCAIRES");
  if (frais && frais.total > 0) alertes.push({ gravite: "info", type: "FRAIS_BANCAIRES", message: `Frais bancaires ce mois-ci : ${frais.total.toFixed(2)} $ (${frais.nombre} prélèvement${frais.nombre > 1 ? "s" : ""}).` });

  // ── Doublons : même compte, même montant sortant, même marchand, à 3 jours ou moins (30 derniers jours).
  const recentes = transactions
    .filter((t) => t.montant < 0 && !INTERNES.has(t.categorie ?? "") && maintenant.getTime() - t.date.getTime() <= 30 * JOUR)
    .sort((a, b) => a.date.getTime() - b.date.getTime());
  const vus = new Set<string>();
  for (let i = 0; i < recentes.length; i++) {
    for (let j = i + 1; j < recentes.length; j++) {
      const a = recentes[i], b = recentes[j];
      if (b.date.getTime() - a.date.getTime() > 3 * JOUR) break;
      if (a.bankAccountId !== b.bankAccountId || cents(a.montant) !== cents(b.montant) || cleContrepartie(a) !== cleContrepartie(b)) continue;
      const cle = `${a.bankAccountId}|${cleContrepartie(a)}|${cents(a.montant)}`;
      if (vus.has(cle)) continue;
      vus.add(cle);
      alertes.push({ gravite: "attention", type: "DOUBLON", bankAccountId: a.bankAccountId, message: `Doublon possible : ${cleContrepartie(a)} ${(-a.montant).toFixed(2)} $ le ${a.date.toISOString().slice(0, 10)} et le ${b.date.toISOString().slice(0, 10)}.` });
    }
  }

  // ── Dépense inhabituelle : sortie du mois > 3 × la médiane des sorties précédentes au même marchand (≥ 3 connues).
  for (const t of duMois.filter((x) => x.montant < 0)) {
    const k = cleContrepartie(t);
    const passe = transactions.filter((x) => x.montant < 0 && x.date < t.date && cleContrepartie(x) === k).map((x) => -x.montant);
    if (passe.length < 3) continue;
    const m = mediane(passe);
    if (m > 0 && -t.montant > MULTIPLE_INHABITUEL * m) {
      alertes.push({ gravite: "attention", type: "DEPENSE_INHABITUELLE", bankAccountId: t.bankAccountId, message: `Dépense inhabituelle : ${k} ${(-t.montant).toFixed(2)} $ le ${t.date.toISOString().slice(0, 10)} (habituellement ~${m.toFixed(2)} $).` });
    }
  }

  // ── Prévision 30 jours : liquidités + clients à encaisser − fournisseurs à payer (retards comptés aujourd'hui).
  const fin = new Date(maintenant.getTime() + HORIZON_JOURS * JOUR);
  const jourDe = (d: Date) => Math.max(0, Math.floor((d.getTime() - maintenant.getTime()) / JOUR));
  const mouvements = new Map<number, number>();
  let encaissements = 0, decaissements = 0;
  for (const r of aRecevoir) if (r.du > 0 && r.echeance <= fin) { encaissements += r.du; mouvements.set(jourDe(r.echeance), (mouvements.get(jourDe(r.echeance)) ?? 0) + r.du); }
  for (const p of aPayer) if (p.du > 0 && p.echeance <= fin) { decaissements += p.du; mouvements.set(jourDe(p.echeance), (mouvements.get(jourDe(p.echeance)) ?? 0) - p.du); }
  // Point bas : les sorties d'un jour passent avant les entrées du même jour (prudent).
  let courant = liquidites, pointBas = liquidites, pointBasJour = 0;
  for (let j = 0; j <= HORIZON_JOURS; j++) {
    courant += mouvements.get(j) ?? 0;
    if (courant < pointBas) { pointBas = courant; pointBasJour = j; }
  }
  const prevision = {
    depart: liquidites,
    encaissements: cents(encaissements),
    decaissements: cents(decaissements),
    fin: cents(liquidites + encaissements - decaissements),
    pointBas: cents(pointBas),
    pointBasLe: new Date(maintenant.getTime() + pointBasJour * JOUR),
    jours: HORIZON_JOURS,
  };
  if (prevision.pointBas < 0) {
    alertes.unshift({ gravite: "critique", type: "PREVISION_NEGATIVE", message: `Manque de liquidités prévu : ${prevision.pointBas.toFixed(2)} $ vers le ${prevision.pointBasLe.toISOString().slice(0, 10)} si les clients paient à l'échéance et les fournisseurs sont payés à temps.` });
  }

  const ordre = { critique: 0, attention: 1, info: 2 } as const;
  alertes.sort((a, b) => ordre[a.gravite] - ordre[b.gravite]);
  return { liquidites, dettes, comptes: lignes, mois: { entrees, sorties, net: cents(entrees - sorties) }, depensesParCategorie, prevision, alertes };
}
