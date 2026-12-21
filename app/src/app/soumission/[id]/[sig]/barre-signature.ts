/**
 * L4-11 — règles de la barre « Signer » collante (téléphone) et du bouton grisé de la page publique de signature.
 * Module neutre (pas "use client") : code pur, testé (barre-signature.test.ts), utilisé par sign-form.tsx.
 */
import { formatCAD } from "@/lib/utils";

export interface EtatBarre {
  /** Composant monté (jamais au rendu serveur : même rendu des deux côtés). */
  monte: boolean;
  /** Signature envoyée (« merci » affiché). */
  signee: boolean;
  /** La zone de signature (nom, signature, case, bouton) est à l'écran. */
  formulaireVisible: boolean;
  /** Un champ de saisie a le focus (clavier ouvert au téléphone : rien de flottant par-dessus). */
  saisieActive: boolean;
  /** La fenêtre « Demander des changements » est ouverte. */
  fenetreOuverte: boolean;
}

/** La barre du bas se montre seulement quand elle aide : jamais par-dessus le formulaire, le clavier ou une fenêtre. */
export function barreVisible(e: EtatBarre): boolean {
  return e.monte && !e.signee && !e.formulaireVisible && !e.saisieActive && !e.fenetreOuverte;
}

/** Total montré dans la barre : celui du formulaire (options cochées, rabais, taxes incluses), ou ce qui manque. */
export function texteTotalBarre(t: { exclusif: boolean; choixFait: boolean; calculOk: boolean; total: number }): string {
  if (t.exclusif && !t.choixFait) return "Choisissez votre option";
  if (!t.calculOk) return "Choix à compléter";
  return formatCAD(t.total);
}

/** Raison affichée à côté du bouton « Accepter » quand il est grisé (null = bouton actif ou envoi en cours). */
export function raisonBoutonGrise(r: { busy: boolean; erreurCalcul: string | null; avecContrat: boolean; contratLu: boolean; consent: boolean }): string | null {
  if (r.busy) return null;
  if (r.erreurCalcul) return r.erreurCalcul;
  if (r.avecContrat && !r.contratLu) return "Faites défiler le contrat jusqu'en bas pour pouvoir l'accepter.";
  if (r.avecContrat && !r.consent) return "Cochez la case d'acceptation ci-dessus pour signer.";
  return null;
}
