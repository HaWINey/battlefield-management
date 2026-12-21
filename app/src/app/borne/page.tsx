/**
 * L5-08 — /borne : tablette de pointage appairée, SANS session de bureau. Page publique SANS action serveur : tout passe
 * par /api/kiosque/* (témoin httpOnly de l'appareil). Aucun composant poste/. L'organisation n'est connue que par le
 * témoin (lu par les routes) : la page reste neutre (jetons de couleur par défaut).
 */
import type { Metadata } from "next";
import { Borne } from "./borne";

export const metadata: Metadata = { title: "Pointage", robots: { index: false, follow: false } };

export default function BornePage() {
  return (
    <main className="min-h-screen bg-background px-4 py-6 text-foreground">
      <Borne />
    </main>
  );
}
