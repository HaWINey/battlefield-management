/** Socle de design : options de la fenêtre de confirmation tirées d'un simple texte (code pur, testé). */
import type { ReactNode } from "react";

export interface OptionsConfirmation {
  titre?: string;
  message?: ReactNode;
  /** Libellé du bouton qui confirme (défaut : verbe du début du texte, sinon « Confirmer »). */
  action?: string;
  /** Libellé du bouton qui renonce (défaut « Annuler »). */
  annuler?: string;
  /** Bouton rouge + focus sur « Annuler » (défaut : déduit du verbe). */
  destructif?: boolean;
}

export type OptionsResolues = Required<Pick<OptionsConfirmation, "titre" | "action" | "annuler" | "destructif">> & { message?: ReactNode };

/** Verbes qui retirent, coupent ou défont quelque chose → bouton rouge. */
const DESTRUCTIFS = new Set(["supprimer", "retirer", "effacer", "révoquer", "désactiver", "archiver", "arrêter", "annuler", "rejeter", "forcer", "écraser"]);

const LONGUEUR_TITRE = 140;

export function verbeDuDebut(texte: string): string | null {
  const m = /^\s*([A-ZÀ-ÖØ-Ý][a-zà-öø-ÿ]+(?:er|ir|re))\b/.exec(texte);
  return m ? m[1] : null;
}

function couper(texte: string): { titre: string; reste: string } {
  const t = texte.trim();
  const saut = t.indexOf("\n\n");
  if (saut > 0) return { titre: t.slice(0, saut).trim(), reste: t.slice(saut + 2).trim() };
  const q = t.search(/\?(\s|$)/);
  if (q > 0 && q < t.length - 1) return { titre: t.slice(0, q + 1).trim(), reste: t.slice(q + 1).trim() };
  return { titre: t, reste: "" };
}

/** Fenêtre « demander » (L3-09) : un champ à remplir, à la place de window.prompt(). */
export interface OptionsDemande {
  titre: string;
  /** Libellé du champ (défaut : aucun, le titre suffit). */
  libelle?: string;
  /** Valeur de départ du champ. */
  valeur?: string;
  /** « nombre » : clavier numérique (la virgule est permise, l'appelant convertit) ; « url » : clavier d'adresse. */
  type?: "texte" | "nombre" | "url";
  /** Phrase d'aide sous le champ. */
  aide?: string;
  /** Libellé du bouton qui valide (défaut « OK »). */
  action?: string;
  /** Libellé du bouton qui renonce (défaut « Annuler »). */
  annuler?: string;
  /** Champ en lecture seule, texte sélectionné, un seul bouton « Fermer » (repli de copie quand le presse-papiers est refusé). */
  aCopier?: boolean;
}

export type OptionsDemandeResolues = Required<Pick<OptionsDemande, "titre" | "valeur" | "type" | "action" | "annuler" | "aCopier">> & Pick<OptionsDemande, "libelle" | "aide">;

export function optionsDemande(o: OptionsDemande): OptionsDemandeResolues {
  const aCopier = o.aCopier ?? false;
  return {
    titre: o.titre.trim() || "Votre réponse",
    libelle: o.libelle,
    valeur: o.valeur ?? "",
    type: o.type ?? "texte",
    aide: o.aide ?? (aCopier ? "Le texte est sélectionné : copiez-le avec Ctrl+C (⌘C sur Mac) ou un appui long." : undefined),
    action: o.action ?? (aCopier ? "Fermer" : "OK"),
    annuler: o.annuler ?? "Annuler",
    aCopier,
  };
}

/** Attributs du champ selon le type (clavier du téléphone). */
export function attributsChamp(type: OptionsDemandeResolues["type"]): { type: "text" | "url"; inputMode: "text" | "decimal" | "url" } {
  if (type === "nombre") return { type: "text", inputMode: "decimal" };
  if (type === "url") return { type: "url", inputMode: "url" };
  return { type: "text", inputMode: "text" };
}

export function optionsConfirmation(o: string | OptionsConfirmation): OptionsResolues {
  const opts: OptionsConfirmation = typeof o === "string" ? {} : o;
  let titre = opts.titre;
  let message = opts.message;
  if (typeof o === "string") {
    const { titre: t, reste } = couper(o);
    if (t.length <= LONGUEUR_TITRE) { titre = t; message = reste || undefined; }
    else { titre = "Confirmer ?"; message = o.trim(); }
  }
  const source = typeof o === "string" ? o : (opts.titre ?? "");
  const verbe = verbeDuDebut(source);
  const destructif = opts.destructif ?? (verbe ? DESTRUCTIFS.has(verbe.toLowerCase()) : false);
  const verbeAnnuler = verbe?.toLowerCase() === "annuler";
  return {
    titre: titre || "Confirmer ?",
    message,
    action: opts.action ?? (verbeAnnuler ? "Oui, annuler" : verbe ?? "Confirmer"),
    annuler: opts.annuler ?? (verbeAnnuler ? "Retour" : "Annuler"),
    destructif,
  };
}
