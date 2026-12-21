/**
 * Contrôles automatiques avant l'envoi (l'infolettre part SANS approbation de l'admin, sauf « Bloquer ») :
 * un seul problème = numéro BLOQUÉ + texto à l'admin. Fonctions pures (testées).
 */
import type { ContenuInfolettre } from "@/lib/infolettre/gabarit";

/** Montants, prix, pourcentages : JAMAIS de prix dans une communication Exemple. */
const PRIX = [
  /\d[\d\s.,]*\s*(\$|\bdollars?\b|k\$)/i,
  /\$\s*\d/,
  /\b\d+(?:[.,]\d+)?\s*%/,
  /\b(prix|co[uû]t(?:e|ent|s)?|tarifs?|rabais|escompte|gratuit(?:e|s)?|aubaine|promo(?:tion)?s?)\b/i,
];

export function textes(c: ContenuInfolettre): { champ: string; texte: string }[] {
  return [
    ["sujet clients", c.clients.sujet], ["aperçu clients", c.clients.preheader], ["intro clients", c.clients.intro],
    ["sujet partenaires", c.partenaires.sujet], ["aperçu partenaires", c.partenaires.preheader],
    ["intro référencement", c.partenaires.introReferencement], ["intro sous-traitants", c.partenaires.introSousTraitants],
    ["titre projet", c.projet.titre], ["texte projet", c.projet.texte],
    ["titre conseil", c.conseil.titre], ...c.conseil.points.flatMap((p, i) => [[`conseil ${i + 1}`, `${p.titre} ${p.texte}`] as [string, string]]),
    ["texte recette", c.recette.texte],
    ["titre référencement", c.referencement.titre], ["texte référencement", c.referencement.texte], ["avantage référencement", c.referencement.avantage],
    ["titre sous-traitants", c.sousTraitants.titre], ["texte sous-traitants", c.sousTraitants.texte],
    ["titre nouvelle", c.nouvelle.titre], ["texte nouvelle", c.nouvelle.texte],
  ].map(([champ, texte]) => ({ champ, texte: texte ?? "" }));
}

export interface Historique {
  projets: string[]; // clés déjà parues
  recettes: string[]; // slugs déjà parus
  sujetsConseil: string[]; // sujets déjà traités
}

/** Mots du sujet (≥ 4 lettres, sans accents) pour comparer deux sujets de conseil. */
const mots = (s: string) =>
  new Set(
    s
      .toLowerCase()
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .split(/[^a-z]+/)
      .filter((m) => m.length >= 4),
  );

export function sujetsSemblables(a: string, b: string): boolean {
  const A = mots(a);
  const B = mots(b);
  if (!A.size || !B.size) return false;
  const communs = [...A].filter((m) => B.has(m)).length;
  return communs / Math.min(A.size, B.size) >= 0.6;
}

export function controler(c: ContenuInfolettre, h: Historique, opts: { nomsInterdits: string[] }): string[] {
  const p: string[] = [];

  for (const { champ, texte } of textes(c)) {
    if (!texte.trim()) p.push(`${champ} : vide`);
    if (PRIX.some((r) => r.test(texte))) p.push(`${champ} : mentionne un prix ou un montant (« ${texte.slice(0, 80)} »)`);
    if (/[—–]/.test(texte)) p.push(`${champ} : tiret long`);
    if (/\{|\}|\[exemple\]|lorem|TODO/i.test(texte)) p.push(`${champ} : texte de gabarit oublié`);
    for (const n of opts.nomsInterdits) {
      if (n.length >= 4 && texte.toLowerCase().includes(n.toLowerCase())) p.push(`${champ} : contient le nom d'un client (« ${n} »)`);
    }
  }
  if (c.clients.sujet.length > 80 || c.partenaires.sujet.length > 80) p.push("sujet trop long (80 caractères max)");
  if (c.conseil.points.length < 2 || c.conseil.points.length > 4) p.push("le conseil doit avoir de 2 à 4 points");

  if (h.projets.includes(c.projet.cle)) p.push(`projet déjà paru (${c.projet.cle})`);
  if (h.recettes.includes(c.recette.slug)) p.push(`recette déjà parue (${c.recette.slug})`);
  const deja = h.sujetsConseil.find((s) => sujetsSemblables(s, c.conseil.sujet));
  if (deja) p.push(`conseil trop proche d'un sujet déjà traité (« ${deja} »)`);
  return p;
}
