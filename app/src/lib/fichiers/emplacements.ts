/**
 * Navigateur de fichiers — « adresses » des emplacements (code pur, partagé serveur/client).
 *
 * Un emplacement est une chaîne courte, mise dans l'adresse de la page (`/documents?l=…`) pour que
 * Précédent / Suivant du navigateur, le rechargement et les liens fonctionnent :
 *   accueil · recents · non-classes · dossiers
 *   clients · client:<id> · client:<id>:<CAT>
 *   prospects · lead:<id> · lead:<id>:<CAT>
 *   dossier:<id> · cat:<CAT>
 * Les dossiers « Clients » et « Prospects » sont VIRTUELS : construits depuis les liens des fichiers
 * (Document.clientId / leadId / projet) et des soumissions — rien n'est copié.
 */

export const CATEGORIES = ["SOUMISSION", "PHOTO", "FACTURE", "RAPPORT", "AUTRE"] as const;
export type Categorie = (typeof CATEGORIES)[number];

export const LIBELLE_CATEGORIE: Record<Categorie, string> = {
  SOUMISSION: "Soumissions",
  PHOTO: "Photos",
  FACTURE: "Factures",
  RAPPORT: "Rapports",
  AUTRE: "Autres documents",
};

export type Emplacement =
  | { type: "accueil" }
  | { type: "recents" }
  | { type: "non-classes" }
  | { type: "dossiers" }
  | { type: "clients" }
  | { type: "prospects" }
  | { type: "client"; id: string; cat: Categorie | null }
  | { type: "lead"; id: string; cat: Categorie | null }
  | { type: "dossier"; id: string }
  | { type: "cat"; cat: Categorie };

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const estCat = (v: string | undefined): v is Categorie => !!v && (CATEGORIES as readonly string[]).includes(v);

/** Lit une adresse ; toute valeur inconnue ou mal formée → accueil (jamais d'erreur). */
export function lireEmplacement(brut: string | null | undefined): Emplacement {
  const v = (brut ?? "").trim();
  if (v === "recents" || v === "non-classes" || v === "dossiers" || v === "clients" || v === "prospects") return { type: v };
  const [t, id, cat, ...reste] = v.split(":");
  if (reste.length) return { type: "accueil" };
  if ((t === "client" || t === "lead") && id && ID.test(id)) {
    if (cat === undefined) return { type: t, id, cat: null };
    return estCat(cat) ? { type: t, id, cat } : { type: "accueil" };
  }
  if (t === "dossier" && id && ID.test(id) && cat === undefined) return { type: "dossier", id };
  if (t === "cat" && estCat(id) && cat === undefined) return { type: "cat", cat: id };
  return { type: "accueil" };
}

export function ecrireEmplacement(e: Emplacement): string {
  switch (e.type) {
    case "client":
    case "lead":
      return e.cat ? `${e.type}:${e.id}:${e.cat}` : `${e.type}:${e.id}`;
    case "dossier":
      return `dossier:${e.id}`;
    case "cat":
      return `cat:${e.cat}`;
    default:
      return e.type;
  }
}

export const lienEmplacement = (e: Emplacement, recherche?: string) => {
  const l = ecrireEmplacement(e);
  const q = new URLSearchParams();
  if (l !== "accueil") q.set("l", l);
  if (recherche?.trim()) q.set("q", recherche.trim());
  const s = q.toString();
  return s ? `/documents?${s}` : "/documents";
};

/**
 * Ce que « déposer ici » veut dire pour un fichier (glisser-déposer, Classer, téléversement).
 * null = on ne peut rien déposer à cet endroit (vues calculées : récents, accueil, listes).
 */
export type Depot =
  | { folderId: string | null }
  | { clientId: string; categorie: Categorie | null }
  | { leadId: string; categorie: Categorie | null }
  | { categorie: Categorie };

export function depotPour(e: Emplacement): Depot | null {
  switch (e.type) {
    case "dossier":
      return { folderId: e.id };
    case "dossiers":
      return { folderId: null };
    case "client":
      return { clientId: e.id, categorie: e.cat };
    case "lead":
      return { leadId: e.id, categorie: e.cat };
    case "cat":
      return { categorie: e.cat };
    default:
      return null;
  }
}
