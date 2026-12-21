/**
 * Jetons {{…}} des ententes de référencement (ententes-texte.ts, ententes-modeles.ts) remplacés par l'identité de
 * l'entreprise (étape 0 T0.3). Code PUR. `html` : valeurs échappées (modèles HTML) ; sinon texte brut (IA).
 */
import type { Identite } from "@/lib/organisation/identite";

const echapperHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");

/** Valeur de chaque jeton pour une entreprise. */
export function valeursJetons(i: Identite): Record<string, string> {
  return {
    // Forme juridique avec majuscule dans les ententes (« 1234-5678 Québec Inc. »).
    raisonSociale: (i.raisonSociale || i.nom).replace(/\binc\.$/, "Inc."),
    licenceRbq: i.licenceRbq ?? "",
    // « 1, rue X, Ville (Québec) G1A 1A1 » : pas de virgule avant le code postal dans le texte juridique.
    adresse: (i.adresseComplete ?? "").replace(/\), ([A-Z]\d[A-Z] ?\d[A-Z]\d)$/i, ") $1"),
    representant: i.representant?.trim() || i.nom,
    marque: i.signature,
    MARQUE: i.signature.toLocaleUpperCase("fr-CA"),
  };
}

export function remplirJetons(texte: string, i: Identite, o: { html?: boolean } = {}): string {
  const v = valeursJetons(i);
  return texte.replace(/\{\{(\w+)\}\}/g, (tout, cle: string) => (cle in v ? (o.html ? echapperHtml(v[cle]) : v[cle]) : tout));
}
