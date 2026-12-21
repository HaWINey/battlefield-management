/**
 * Registre des fournisseurs d'identité (Google, Microsoft, Apple). Règles et sécurité : fournisseurs-regles.ts.
 *
 * Un fournisseur n'est offert que s'il figure dans AUTH_FOURNISSEURS_ACTIFS (défaut vide = aucun, rien ne change) ET
 * que ses identifiants sont configurés. Portées minimales (identité + courriel), jamais celles de Gmail / Agenda.
 * Ajouter un fournisseur : une clé dans fournisseurs-regles.ts + une entrée ici (identifiants + construction).
 */
import type { Provider } from "next-auth/providers";
import Google from "next-auth/providers/google";
import MicrosoftEntraID from "next-auth/providers/microsoft-entra-id";
import Apple from "next-auth/providers/apple";
import { fournisseursDeLaListe, ID_AUTHJS, LIBELLE_FOURNISSEUR, type CleFournisseur } from "./fournisseurs-regles";

interface Identifiants {
  id: string;
  secret: string;
}

interface Entree {
  identifiants: () => Identifiants | null;
  creer: (ids: Identifiants) => Provider;
}

const paire = (id: string | undefined, secret: string | undefined): Identifiants | null =>
  id?.trim() && secret?.trim() ? { id: id.trim(), secret: secret.trim() } : null;

const REGISTRE: Record<CleFournisseur, Entree> = {
  google: {
    // Client dédié de préférence ; sinon le client OAuth de Exemple (Gmail / Agenda), avec la seule portée d'identité.
    identifiants: () => paire(process.env.AUTH_GOOGLE_ID, process.env.AUTH_GOOGLE_SECRET) ?? paire(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET),
    creer: ({ id, secret }) =>
      Google({ clientId: id, clientSecret: secret, authorization: { params: { scope: "openid email profile", prompt: "select_account" } } }),
  },
  microsoft: {
    // Locataire « common » (comptes personnels ET professionnels) sauf AUTH_MICROSOFT_ENTRA_ID_TENANT_ID.
    identifiants: () => paire(process.env.AUTH_MICROSOFT_ENTRA_ID_ID, process.env.AUTH_MICROSOFT_ENTRA_ID_SECRET),
    creer: ({ id, secret }) =>
      MicrosoftEntraID({
        clientId: id,
        clientSecret: secret,
        issuer: `https://login.microsoftonline.com/${process.env.AUTH_MICROSOFT_ENTRA_ID_TENANT_ID?.trim() || "common"}/v2.0`,
        // Sans User.Read (Graph) : identité + courriel seulement ; pas d'appel à Graph pour la photo.
        authorization: { params: { scope: "openid profile email" } },
        profile: (p) => ({ id: p.sub, name: p.name ?? null, email: p.email ?? null, image: null }),
      }),
  },
  apple: {
    // AUTH_APPLE_SECRET = jeton client signé (JWT ES256), à renouveler au plus tous les 6 mois.
    identifiants: () => paire(process.env.AUTH_APPLE_ID, process.env.AUTH_APPLE_SECRET),
    creer: ({ id, secret }) => Apple({ clientId: id, clientSecret: secret }),
  },
};

export interface FournisseurOffert {
  cle: CleFournisseur;
  idAuthjs: string;
  libelle: string;
}

/** Fournisseurs actifs ET configurés, dans l'ordre d'affichage. */
export function fournisseursOfferts(): FournisseurOffert[] {
  return fournisseursDeLaListe(process.env.AUTH_FOURNISSEURS_ACTIFS)
    .filter((c) => REGISTRE[c].identifiants())
    .map((c) => ({ cle: c, idAuthjs: ID_AUTHJS[c], libelle: LIBELLE_FOURNISSEUR[c] }));
}

/** Providers Auth.js des fournisseurs offerts (liste vide par défaut). */
export function providersExternes(): Provider[] {
  return fournisseursOfferts().map((f) => REGISTRE[f.cle].creer(REGISTRE[f.cle].identifiants()!));
}
