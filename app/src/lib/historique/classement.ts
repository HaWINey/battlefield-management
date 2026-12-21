import type { TypeDocumentHistorique } from "@prisma/client";

/**
 * Classement d'un document d'historique SANS IA (§2.1) : nom du fichier, chemin (dossier « Factures 2024/ »…) et
 * mots-clés du texte lu en code. En cas de doute : INCONNU (l'extraction IA, lot H2, tranche dans le même appel).
 * Module PUR.
 */

const sansAccents = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

const MOTIFS: { type: TypeDocumentHistorique; nom: RegExp; texte: RegExp }[] = [
  {
    type: "SOUMISSION",
    nom: /(soumission|devis|\bsou[-_ ]?\d|quote|estimation|estime|proposition|offre de service)/,
    texte: /(soumission|devis|estimation|proposition|offre de service|valide (pour|jusqu)|signature du client|acompte)/g,
  },
  {
    type: "FACTURE_FOURNISSEUR",
    nom: /(factur|invoice|\bfac[-_ ]|recu|receipt|bon de livraison|achat)/,
    texte: /(facture|invoice|bon de livraison|vendu a|sold to|no\.? de client|numero de compte|quantite livree|sku|code produit)/g,
  },
  {
    type: "RAPPORT",
    nom: /(rapport|journal|feuilles? de temps|timesheet|heures|punch|chantier)/,
    texte: /(rapport de chantier|journal de chantier|feuille de temps|heures travaillees|heures-personne|timesheet|equipe sur place)/g,
  },
  {
    type: "LISTE_PRIX",
    nom: /(liste de prix|price ?list|tarif|catalogue)/,
    texte: /(liste de prix|price list|prix en vigueur|tarif)/g,
  },
];

export function classerSansIa(nom: string, chemin: string | null, texte: string | null): TypeDocumentHistorique {
  const n = sansAccents(`${chemin ?? ""} ${nom}`);
  const t = sansAccents((texte ?? "").slice(0, 20_000));
  let meilleur: TypeDocumentHistorique = "INCONNU";
  let score = 0;
  let egalite = false;
  for (const m of MOTIFS) {
    const s = (m.nom.test(n) ? 3 : 0) + Math.min(4, (t.match(m.texte) ?? []).length);
    if (s > score) { meilleur = m.type; score = s; egalite = false; }
    else if (s === score && s > 0) egalite = true;
  }
  return score >= 2 && !egalite ? meilleur : "INCONNU";
}
