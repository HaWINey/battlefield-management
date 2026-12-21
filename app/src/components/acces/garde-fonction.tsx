import React from "react";
import Link from "next/link";
import { etatFonction } from "@/lib/acces/garde";
import { FEATURES, MESSAGE_FONCTION_NON_INCLUSE, SANS_LECTURE, type CleFonction } from "@/lib/acces/fonctions";

/**
 * Garde serveur d'une section de pages (module 13 R6–R7), posée dans le layout.tsx de la section (voir PAGES dans
 * lib/acces/fonctions.ts ; un test vérifie que chaque page déclarée a son layout). Fonction incluse : rendu
 * inchangé. Désactivée : « Fonction non incluse dans votre accès », ou les pages en LECTURE SEULE avec un bandeau
 * si la fonction garde ses données lisibles (lectureSeuleSiDesactive) — les écritures sont refusées par action().
 */
export async function GardeFonction({ cle, children, sansLecture = false }: { cle: CleFonction; children: React.ReactNode; sansLecture?: boolean }) {
  // sansLecture : section qui montre des comptes de la PLATEFORME/de l'opératrice (Postiz, ChatbotX, Meta, catalogue
  // commun) plutôt que des données de l'entreprise → désactivée = refusée, jamais « lecture seule ».
  const brut = await etatFonction(cle);
  const etat = (sansLecture || SANS_LECTURE.includes(cle)) && brut === "lecture" ? "refuse" : brut;
  if (etat === "permis") return <>{children}</>;
  const nom = FEATURES[cle].libelle;
  if (etat === "lecture") {
    return (
      <>
        <div role="status" data-fonction-lecture-seule={cle} className="mb-4 rounded-md border border-warning-bord bg-warning-doux px-4 py-2 text-sm text-warning">
          {MESSAGE_FONCTION_NON_INCLUSE} ({nom}) : vos données restent consultables en lecture seule, aucune modification n&apos;est possible.
        </div>
        {children}
      </>
    );
  }
  return (
    <div data-fonction-refusee={cle} className="mx-auto max-w-lg space-y-2 py-16 text-center">
      <h1 className="text-lg font-medium">{MESSAGE_FONCTION_NON_INCLUSE}</h1>
      <p className="text-sm text-muted-foreground">
        « {nom} » ne fait pas partie de l&apos;accès de votre entreprise. Voir <Link className="underline" href="/reglages/abonnement">Abonnement</Link>.
      </p>
    </div>
  );
}
