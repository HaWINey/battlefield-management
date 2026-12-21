import { BandeauAttente } from "@/components/hors-ligne/bandeau-attente";

/**
 * Lot 5 (L5-01) — gabarit commun des écrans du terrain (/m/*) : bandeau de la file hors ligne en haut (« 3 envois en
 * attente », « Tout est envoyé »), et relance de la file à l'ouverture, au premier plan et au retour du réseau.
 * Rien en attente : rien d'affiché (le conteneur vide est masqué). Chaque section garde son propre gabarit (gardes).
 */
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <div className="mx-auto w-full max-w-3xl px-3 pt-3 empty:hidden">
        <BandeauAttente />
      </div>
      {children}
    </>
  );
}
