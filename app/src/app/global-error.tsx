"use client";

/**
 * Dernier filet (L3-02) : erreur dans le gabarit racine lui-même. Remplace tout le document, donc rend son propre
 * `<html><body>`, en styles en ligne (ni thème, ni police, ni composant : rien qui puisse lui-même échouer).
 * Aucun détail technique montré ; seul l'identifiant `digest` (à retrouver dans le journal du serveur).
 */
export default function ErreurGlobale({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="fr">
      <body style={{ margin: 0, minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "system-ui, -apple-system, sans-serif", background: "#faf8f9", color: "#1a1718" }}>
        <main style={{ maxWidth: 420, padding: 24, textAlign: "center" }}>
          <h1 style={{ fontSize: 20, fontWeight: 600, margin: "0 0 12px" }}>Cette page n&apos;a pas pu s&apos;afficher</h1>
          <p style={{ fontSize: 14, color: "#5f585b", margin: "0 0 16px" }}>
            Une erreur est survenue. Vos données ne sont pas touchées. Réessayez dans un instant ; si le problème revient, notez le code ci-dessous.
          </p>
          {error.digest ? <p style={{ fontFamily: "monospace", fontSize: 12, color: "#5f585b", margin: "0 0 16px" }}>Code : {error.digest}</p> : null}
          <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
            <button type="button" onClick={() => reset()} style={{ padding: "8px 16px", borderRadius: 6, border: "none", background: "#b13a5a", color: "#fff", fontSize: 14, fontWeight: 600, cursor: "pointer" }}>
              Réessayer
            </button>
            {/* Lien plein (pas next/link) : recharge tout le document, y compris le gabarit racine en erreur. */}
            <a href="/" style={{ padding: "8px 16px", borderRadius: 6, border: "1px solid #ddd5d8", color: "inherit", fontSize: 14, fontWeight: 600, textDecoration: "none" }}>
              Retour à l&apos;accueil
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
