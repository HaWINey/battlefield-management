/**
 * Devis d'import (§1.2) : AVANT tout traitement IA, nombre de fichiers, pages qui iront à l'IA, coût estimé et ce qui
 * reste dans les enveloppes. Le bouton « Lancer l'analyse » sert de confirmation. Fonction PURE (testée).
 */
import type { LectureDocumentHistorique, StatutDocumentHistorique, TypeDocumentHistorique } from "@prisma/client";
import { COUT_PAGE_TEXTE_USD, COUT_PAGE_VISION_USD, COUT_TABLEUR_USD, PAGES_MAX_SANS_CHOIX, PAGES_VISION_MAX } from "./constantes";

export interface DocumentDevis {
  statut: StatutDocumentHistorique;
  lecture: LectureDocumentHistorique | null;
  pages: number | null;
  pagesSansTexte: number | null;
  typeDetecte: TypeDocumentHistorique;
  taille: number;
}

export interface Enveloppes { pagesUtilisees: number; pagesLimite: number | null; coutUtiliseUsd: number; budgetUsd: number | null }

export interface Devis {
  fichiers: number;
  doublons: number;
  refuses: number;
  echecs: number;
  /** Lus entièrement en code (tableurs aux colonnes reconnues) : aucun coût IA. */
  enCode: number;
  /** Documents qui iront à l'IA. */
  aAnalyser: number;
  /** Documents de plus de PAGES_MAX_SANS_CHOIX pages : pages à choisir (seules les 30 premières sont comptées). */
  aChoisir: number;
  pagesTotal: number;
  pagesTexte: number;
  pagesVision: number;
  pagesIa: number;
  coutEstimeUsd: number;
  parType: Record<TypeDocumentHistorique, number>;
  pagesRestantes: number | null;
  budgetRestantUsd: number | null;
  /** L'analyse dépasserait une enveloppe : lancement refusé (recharge nécessaire). */
  depasse: boolean;
}

const TYPES: TypeDocumentHistorique[] = ["INCONNU", "SOUMISSION", "FACTURE_FOURNISSEUR", "RAPPORT", "LISTE_PRIX", "HORS_SUJET"];

export function calculerDevis(docs: DocumentDevis[], env: Enveloppes): Devis {
  const d: Devis = {
    fichiers: docs.length, doublons: 0, refuses: 0, echecs: 0, enCode: 0, aAnalyser: 0, aChoisir: 0,
    pagesTotal: 0, pagesTexte: 0, pagesVision: 0, pagesIa: 0, coutEstimeUsd: 0,
    parType: Object.fromEntries(TYPES.map((t) => [t, 0])) as Devis["parType"],
    pagesRestantes: null, budgetRestantUsd: null, depasse: false,
  };
  let cout = 0;
  for (const doc of docs) {
    if (doc.statut === "DOUBLON") { d.doublons++; continue; }
    if (doc.statut === "REFUSE") { d.refuses++; continue; }
    if (doc.statut === "ECHEC") { d.echecs++; continue; }
    d.parType[doc.typeDetecte]++;
    const pages = Math.max(1, doc.pages ?? 1);
    d.pagesTotal += pages;
    // Déjà extrait en code (tableur reconnu) ou hors sujet / déjà traité : rien pour l'IA.
    if (doc.statut !== "LU") { if (doc.statut === "A_REVISER" && doc.lecture === "TABLEUR") d.enCode++; continue; }
    if (doc.typeDetecte === "HORS_SUJET") continue;
    d.aAnalyser++;
    if (doc.lecture === "TABLEUR") { d.pagesTexte += 1; cout += COUT_TABLEUR_USD; continue; }
    const comptees = Math.min(pages, PAGES_MAX_SANS_CHOIX);
    if (pages > PAGES_MAX_SANS_CHOIX) d.aChoisir++;
    const sansTexte = Math.min(doc.pagesSansTexte ?? 0, comptees);
    const vision = Math.min(sansTexte, PAGES_VISION_MAX);
    const texte = doc.lecture === "IMAGE" || doc.lecture === "PDF_NUMERISE" ? 0 : comptees - sansTexte;
    d.pagesTexte += texte;
    d.pagesVision += vision;
    cout += texte * COUT_PAGE_TEXTE_USD + vision * COUT_PAGE_VISION_USD;
  }
  d.pagesIa = d.pagesTexte + d.pagesVision;
  d.coutEstimeUsd = Math.round(cout * 100) / 100;
  if (env.pagesLimite !== null) d.pagesRestantes = Math.max(0, env.pagesLimite - env.pagesUtilisees);
  if (env.budgetUsd !== null) d.budgetRestantUsd = Math.max(0, Math.round((env.budgetUsd - env.coutUtiliseUsd) * 100) / 100);
  d.depasse = (d.pagesRestantes !== null && d.pagesIa > d.pagesRestantes) || (d.budgetRestantUsd !== null && d.coutEstimeUsd > d.budgetRestantUsd);
  return d;
}
