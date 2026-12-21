/**
 * Palette ⌘K (L3-05) — logique PURE, sans React : liste affichée et ses groupes, messages, annonce pour le lecteur
 * d'écran, et suivi des requêtes (une réponse lente arrivée après une plus récente est ignorée). Module neutre (ni
 * "use client" ni serveur) : testé par search-palette-logique.test.ts.
 */
import { correspondAvecSynonymes } from "@/lib/commandes-synonymes";
import type { FenetreCreation } from "@/lib/commandes";

export interface Resultat {
  type: string;
  label: string;
  href: string;
  /** 2e ligne : téléphone, ville, étape… */
  detail?: string;
  /** Création ouverte en fenêtre sur la page courante (L3-07) au lieu d'aller à `href`. */
  fenetre?: FenetreCreation;
  /** L11-14 : mots cherchés en plus du libellé, jamais affichés (onglets des Réglages : « heures » → Disponibilités). */
  motsCles?: string;
}

export type Groupe = "recents" | "commandes" | "fiches";

export interface Element extends Resultat {
  groupe: Groupe;
  /** En-tête affiché au-dessus de l'élément (premier de son groupe). */
  entete?: string;
}

/** Nombre de commandes gardées quand une fiche est cherchée (les fiches suivent). */
export const MAX_COMMANDES_AVEC_FICHES = 6;
/** Longueur à partir de laquelle on cherche des fiches. */
export const MIN_CARACTERES = 2;

/** En-têtes des groupes de fiches (type renvoyé par /api/search → titre au pluriel). */
const TITRES_TYPES: Record<string, string> = {
  Lead: "Leads",
  Client: "Clients",
  Soumission: "Soumissions",
  Projet: "Projets",
  Facture: "Factures",
  Employé: "Employés",
  Partenaire: "Partenaires",
  "Sous-traitant": "Sous-traitants",
  Fournisseur: "Fournisseurs",
};

export const titreDuType = (type: string): string => TITRES_TYPES[type] ?? type;

/**
 * Commandes dont le type + libellé contiennent chaque mot tapé (sans accents), ou un synonyme connu (L3-07 :
 * « devis » / « estimé » → Soumission, « agenda » → Planification ; `lib/commandes-synonymes.ts`).
 */
export function filtrerCommandes(commandes: Resultat[], q: string): Resultat[] {
  const t = q.trim();
  if (!t) return commandes;
  return commandes.filter((c) => correspondAvecSynonymes(`${c.type} ${c.label}${c.motsCles ? ` ${c.motsCles}` : ""}`, t));
}

/**
 * Liste affichée, dans l'ordre du clavier. Sans texte : récents puis commandes. Texte trop court : commandes trouvées.
 * Sinon : quelques commandes puis les fiches, groupées par type dans l'ordre reçu (Leads, Clients, Soumissions…).
 */
export function construireListe(p: { q: string; recents: Resultat[]; commandes: Resultat[]; fiches: Resultat[] }): Element[] {
  const q = p.q.trim();
  const commandes = filtrerCommandes(p.commandes, q);
  const out: Element[] = [];
  const ajouter = (r: Resultat, groupe: Groupe, entete?: string) => out.push({ ...r, groupe, ...(entete ? { entete } : {}) });

  if (!q) p.recents.forEach((r, i) => ajouter(r, "recents", i === 0 ? "Ouverts récemment" : undefined));
  const cmds = q.length < MIN_CARACTERES ? commandes : commandes.slice(0, MAX_COMMANDES_AVEC_FICHES);
  cmds.forEach((c, i) => ajouter(c, "commandes", i === 0 ? "Aller à, créer" : undefined));
  if (q.length >= MIN_CARACTERES) {
    // Regroupe par type en gardant l'ordre d'arrivée des types.
    const ordre: string[] = [];
    const parType = new Map<string, Resultat[]>();
    for (const f of p.fiches) {
      if (!parType.has(f.type)) {
        parType.set(f.type, []);
        ordre.push(f.type);
      }
      parType.get(f.type)!.push(f);
    }
    for (const t of ordre) parType.get(t)!.forEach((f, i) => ajouter(f, "fiches", i === 0 ? titreDuType(t) : undefined));
  }
  return out;
}

/** Message quand la liste est vide. */
export function messageVide(q: string, chargement: boolean): string {
  if (chargement) return "Recherche…";
  if (q.trim().length < MIN_CARACTERES) return "Tapez au moins 2 caractères pour chercher une fiche.";
  return "Aucun résultat.";
}

/** Annonce pour le lecteur d'écran (zone aria-live). */
export function annonce(q: string, chargement: boolean, nbFiches: number): string {
  if (q.trim().length < MIN_CARACTERES) return "";
  if (chargement) return "Recherche…";
  if (nbFiches === 0) return "Aucune fiche trouvée.";
  return nbFiches === 1 ? "1 fiche trouvée." : `${nbFiches} fiches trouvées.`;
}

/** Nouvelle position active après une flèche (bornée à la liste). */
export function deplacer(active: number, sens: 1 | -1, longueur: number): number {
  if (longueur <= 0) return 0;
  return Math.min(Math.max(active + sens, 0), longueur - 1);
}

/**
 * Suivi des requêtes de la palette : chaque recherche annule la précédente (AbortController) et reçoit un jeton ; seule
 * la réponse du jeton courant est affichée (une réponse lente arrivée après une plus récente est ignorée).
 */
export function suiviRequetes() {
  let courant = 0;
  let ctrl: AbortController | null = null;
  return {
    demarrer(): { jeton: number; signal: AbortSignal } {
      ctrl?.abort();
      ctrl = new AbortController();
      courant += 1;
      return { jeton: courant, signal: ctrl.signal };
    },
    /** Annule ce qui est en vol (texte changé, palette fermée) : aucune réponse en cours ne sera affichée. */
    annuler(): void {
      ctrl?.abort();
      ctrl = null;
      courant += 1;
    },
    estCourante(jeton: number): boolean {
      return jeton === courant;
    },
  };
}
