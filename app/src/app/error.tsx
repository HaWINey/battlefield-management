"use client";

import type { CSSProperties } from "react";

/** Palette du site public (mêmes valeurs que `app/not-found.tsx`) : couleurs seulement, aucun nom ni logo. */
const THEME_OPERATRICE = {
  "--background": "30 29% 97%", "--foreground": "340 6% 10%", "--card": "0 0% 100%", "--card-foreground": "340 6% 10%",
  "--primary": "345 51% 46%", "--primary-foreground": "30 29% 97%", "--muted": "17 24% 94%", "--muted-foreground": "340 5% 39%",
  "--border": "352 13% 88%", "--input": "344 4% 53%", "--ring": "345 51% 46%", "--radius": "0.375rem",
} as CSSProperties;

/**
 * Erreur dans une page PUBLIQUE (signature de soumission, suivi, portail, RDV, partage…) (L3-02) : page en français,
 * sans composants `poste/` ni session. Identité NEUTRE (audit 2e organisation, F4) : composant client, il ne connaît pas
 * la compagnie du lien (la page qui a échoué n'est plus là pour la donner) ; il ne montre donc ni nom ni logo — avant, le
 * logo de Exemple, même pour un lien d'une autre compagnie. Les pages du CRM gardent `app/(app)/error.tsx` (retour à
 * l'accueil du rôle) ; une erreur du gabarit racine lui-même tombe dans `global-error.tsx`. Aucun détail technique :
 * seul l'identifiant `digest` (journal du serveur).
 */
export default function ErreurPublique({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div style={THEME_OPERATRICE} className="min-h-dvh bg-background text-foreground">
      <div style={{ fontFamily: "Montserrat, system-ui, sans-serif" }}>
        <main className="mx-auto max-w-2xl px-4 py-16">
          <h1 className="text-2xl font-light sm:text-3xl">Cette page n&apos;a pas pu s&apos;afficher</h1>
          <p className="mt-4 text-base text-muted-foreground">
            Une erreur est survenue de notre côté. Réessayez dans un instant ; si le problème revient, contactez-nous et nous vous enverrons un nouveau lien.
          </p>
          {error.digest ? <p className="mt-4 font-mono text-xs text-muted-foreground">Code : {error.digest}</p> : null}
          <div className="mt-8">
            <button type="button" onClick={() => reset()} className="rounded-md bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground">
              Réessayer
            </button>
          </div>
        </main>
      </div>
    </div>
  );
}
