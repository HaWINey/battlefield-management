/**
 * Contrôles automatiques d'une lecture de reçu (code PUR, aucun import serveur : importable côté client).
 * Chaque contrôle dit quels champs surligner et, en français clair, quoi faire.
 */

import { TPS_RATE, TVQ_RATE } from "@/lib/taxes";
import type { ChampRecu, ControleRecu, LectureRecu } from "./types";

/** Écart permis entre la somme des montants et le total (arrondis). */
const ECART_SOMME = 0.02;
/** Écart permis entre une taxe lue et son taux théorique. */
const ECART_TAUX = 0.05;
/** Confiance par champ sous laquelle le champ est signalé. */
export const CONFIANCE_MIN_CHAMP = 70;

const LIBELLES: Record<ChampRecu, string> = {
  fournisseur: "le fournisseur",
  date: "la date",
  heure: "l'heure d'achat",
  sousTotal: "le sous-total",
  tps: "la TPS",
  tvq: "la TVQ",
  pourboire: "le pourboire",
  total: "le total",
  categorie: "la catégorie",
  numeroPiece: "le numéro de pièce",
  echeance: "l'échéance",
};

const argent = (n: number) => `${n.toFixed(2).replace(".", ",")} $`;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** « 2026-03-04 » → « 4 mars 2026 ». */
function jourLisible(iso: string): string {
  const mois = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
  const [a, m, j] = iso.split("-").map(Number);
  return m >= 1 && m <= 12 ? `${j === 1 ? "1er" : j} ${mois[m - 1]} ${a}` : iso;
}

/** Même jour, un an plus tôt (AAAA-MM-JJ, comparable en texte). */
function ilYaUnAn(aujourdhui: string): string {
  return `${Number(aujourdhui.slice(0, 4)) - 1}${aujourdhui.slice(4)}`;
}

export function controlerRecu(l: LectureRecu, ctx: { aujourdhui: string; clotureLe: string | null }): ControleRecu[] {
  const c: ControleRecu[] = [];

  if (!l.fournisseur?.trim()) {
    c.push({ code: "FOURNISSEUR_MANQUANT", gravite: "erreur", champs: ["fournisseur"], message: "Fournisseur non lu : écris le nom du commerce tel qu'il apparaît sur le reçu." });
  }

  if (l.total === null) {
    c.push({ code: "TOTAL_MANQUANT", gravite: "erreur", champs: ["total"], message: "Total non lu : entre le grand total payé (taxes comprises) indiqué sur le reçu." });
  }

  // Somme : sous-total + TPS + TVQ + pourboire = total.
  if (l.total !== null && l.sousTotal !== null) {
    const calcule = r2(l.sousTotal + (l.tps ?? 0) + (l.tvq ?? 0) + (l.pourboire ?? 0));
    if (Math.abs(r2(calcule - l.total)) > ECART_SOMME) {
      c.push({
        code: "SOMME",
        gravite: "erreur",
        champs: ["sousTotal", "tps", "tvq", "pourboire", "total"],
        message: `Les montants ne balancent pas : sous-total + TPS + TVQ + pourboire = ${argent(calcule)}, mais le total lu est ${argent(l.total)} (écart de ${argent(Math.abs(r2(calcule - l.total)))}). Compare chaque montant avec le reçu et corrige celui qui est mal lu.`,
      });
    }
  }

  // Coupon de carte ≠ total de la facture (paiement partiel, ou pourboire ajouté au coupon). Avis seulement : le total
  // inscrit reste celui de la facture ; aucun paiement partiel n'est enregistré par le scanner (lib/scan/enregistrer.ts).
  const payeCarte = l.montantPayeCarte ?? null;
  if (payeCarte !== null && l.total !== null && Math.abs(r2(payeCarte - l.total)) > ECART_SOMME) {
    const carte = l.carteFin ? ` (carte •••• ${l.carteFin})` : "";
    const ecart = argent(Math.abs(r2(l.total - payeCarte)));
    c.push({
      code: "PAIEMENT_CARTE",
      gravite: "avertissement",
      champs: [],
      message: Math.abs(payeCarte) < Math.abs(l.total)
        ? `Payé par carte : ${argent(payeCarte)} sur ${argent(l.total)}${carte}. Le total inscrit reste celui de la facture. Si le solde de ${ecart} reste dû au fournisseur, choisis « À payer plus tard » ; s'il a été payé autrement (autre carte, comptant), garde « Déjà payée ».`
        : `Payé par carte : ${argent(payeCarte)} sur ${argent(l.total)}${carte}, soit ${ecart} de plus que la facture. Un pourboire ajouté sur le coupon ? Vérifie le pourboire et le total.`,
    });
  }

  // Taux de taxes (sur le sous-total).
  if (l.sousTotal !== null && l.sousTotal !== 0) {
    const tps = l.tps ?? 0;
    const tvq = l.tvq ?? 0;
    if (tps === 0 && tvq === 0) {
      c.push({
        code: "AUCUNE_TAXE",
        gravite: "avertissement",
        champs: ["tps", "tvq"],
        message: "Aucune taxe sur ce reçu. C'est normal pour un achat exonéré, hors Québec ou d'un petit fournisseur non inscrit ; sinon, entre la TPS et la TVQ imprimées.",
      });
    } else {
      const tpsAttendue = r2(l.sousTotal * TPS_RATE);
      const tvqAttendue = r2(l.sousTotal * TVQ_RATE);
      if (Math.abs(r2(tps - tpsAttendue)) > ECART_TAUX) {
        c.push({
          code: "TAUX_TPS",
          gravite: "avertissement",
          champs: ["tps", "sousTotal"],
          message: `TPS inhabituelle : ${argent(tps)} lue, ${argent(tpsAttendue)} attendue (5 % de ${argent(l.sousTotal)}). Vérifie la TPS et le sous-total sur le reçu (des articles exonérés expliquent parfois l'écart).`,
        });
      }
      if (Math.abs(r2(tvq - tvqAttendue)) > ECART_TAUX) {
        c.push({
          code: "TAUX_TVQ",
          gravite: "avertissement",
          champs: ["tvq", "sousTotal"],
          message: `TVQ inhabituelle : ${argent(tvq)} lue, ${argent(tvqAttendue)} attendue (9,975 % de ${argent(l.sousTotal)}). Vérifie la TVQ et le sous-total sur le reçu (des articles exonérés expliquent parfois l'écart).`,
        });
      }
    }
  }

  // Lignes : leur somme = sous-total.
  if (l.lignes.length > 0 && l.sousTotal !== null) {
    const somme = r2(l.lignes.reduce((s, x) => s + x.montant, 0));
    if (Math.abs(r2(somme - l.sousTotal)) > ECART_SOMME) {
      c.push({
        code: "LIGNES",
        gravite: "avertissement",
        champs: ["sousTotal"],
        message: `Les lignes lues totalisent ${argent(somme)}, mais le sous-total est ${argent(l.sousTotal)}. Une ligne est peut-être manquante ou mal lue : vérifie le détail avant de répartir la facture.`,
      });
    }
  }

  // Date.
  if (!l.date) {
    c.push({ code: "DATE_MANQUANTE", gravite: "erreur", champs: ["date"], message: "Date non lue : entre la date d'achat imprimée sur le reçu." });
  } else {
    if (l.date > ctx.aujourdhui) {
      c.push({
        code: "DATE_FUTURE",
        gravite: "erreur",
        champs: ["date"],
        message: `Date dans le futur (${jourLisible(l.date)}). Le jour et le mois sont peut-être inversés : corrige la date selon le reçu.`,
      });
    } else if (l.date < ilYaUnAn(ctx.aujourdhui)) {
      c.push({
        code: "DATE_ANCIENNE",
        gravite: "avertissement",
        champs: ["date"],
        message: `Reçu de plus de 12 mois (${jourLisible(l.date)}). Vérifie la date ; si elle est juste, assure-toi qu'il n'a pas déjà été saisi.`,
      });
    }
    if (ctx.clotureLe && l.date <= ctx.clotureLe) {
      c.push({
        code: "PERIODE_FERMEE",
        gravite: "erreur",
        champs: ["date"],
        message: `La comptabilité est fermée jusqu'au ${jourLisible(ctx.clotureLe)} : ce reçu du ${jourLisible(l.date)} ne peut pas y être inscrit. Si la date est mal lue, corrige-la ; sinon, demande au comptable de rouvrir la période ou inscris la dépense à une date après le ${jourLisible(ctx.clotureLe)}.`,
      });
    }
  }

  if (l.heure !== null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(l.heure)) {
    c.push({ code: "HEURE_INVALIDE", gravite: "avertissement", champs: ["heure"], message: `Heure d'achat illisible (« ${l.heure} ») : écris-la sous la forme 14:35, ou laisse-la vide.` });
  }

  // Confiance par champ.
  for (const [champ, conf] of Object.entries(l.confiances ?? {}) as [ChampRecu, number | undefined][]) {
    if (typeof conf === "number" && conf < CONFIANCE_MIN_CHAMP && LIBELLES[champ]) {
      c.push({
        code: "CONFIANCE",
        gravite: "avertissement",
        champs: [champ],
        message: `Lecture incertaine de ${LIBELLES[champ]} (confiance ${Math.round(conf)} %) : compare avec le reçu.`,
      });
    }
  }

  return c;
}
