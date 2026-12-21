/* eslint-disable @next/next/no-img-element */
import { sousTitreTerritoire, territoireDe, type Identite } from "@/lib/organisation/identite";
import { cheminFichierMarque, paletteSoumission } from "@/lib/marque/marque";

/**
 * Cadre des pages publiques de la demande de prix : identité de l'entreprise (module 13 T13.9) — opératrice : identité
 * officielle OPERATRICE (logo, rose #d04c6c, crème), inchangée ; autre organisation : son logo (sinon rien) et sa couleur.
 * `identite` : celle de l'organisation de la LIGNE (fiche, demande) — obligatoire depuis l'audit 2e organisation (C3) :
 * sans elle, la page d'une autre compagnie s'affichait au nom de l'opératrice.
 */
export async function CadreSousTraitant({ children, sousTitre: sousTitreDonne, identite }: { children: React.ReactNode; sousTitre?: string; identite: Identite }) {
  // Défaut : « Sous-traitance · <territoire> » (opératrice : Québec et Lévis ; autre : sa ville, sinon la rubrique seule).
  const sousTitre = sousTitreDonne ?? sousTitreTerritoire("Sous-traitance", territoireDe(identite));
  const m = identite.marque;
  const src = m.logosIntegres ? "/marque/logo.png" : cheminFichierMarque(m, "logo");
  const logo = src ? <img src={src} alt={`${identite.signature.toLocaleUpperCase("fr-CA")}${m.operatrice ? " — Construction · Rénovation · Terrassement" : ""}`} width={56} height={56} className={m.operatrice ? "h-14 w-14" : "h-14 w-14 object-contain"} /> : null;
  return (
    <main className="min-h-screen pb-16" style={{ background: "#faf8f6", color: "#1a1718" }}>
      <div style={{ height: 6, background: paletteSoumission(m).rose }} />
      <header className="border-b bg-white">
        <div className="mx-auto flex max-w-2xl items-center gap-3 px-4 py-3">
          {logo && (identite.siteUrl ? <a href={identite.siteUrl} className="shrink-0">{logo}</a> : <span className="shrink-0">{logo}</span>)}
          <div>
            <p className="font-semibold leading-tight">{identite.nom}</p>
            <p className="text-xs" style={{ color: "#6b6466" }}>{sousTitre}</p>
          </div>
        </div>
      </header>
      <div className="mx-auto max-w-2xl space-y-6 px-4 pt-6">{children}</div>
    </main>
  );
}
