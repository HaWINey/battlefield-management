import type { ThemeOrganisation } from "@/lib/marque/theme";

/**
 * Feuille du thème d'une organisation (module 13 R19), posée APRÈS globals.css (dans le <body>) : ses variables
 * passent devant celles de globals.css. Organisation opératrice : `css` null → rien n'est rendu (Exemple identique).
 * Calculer le thème DANS la page ou le gabarit (themeDeLOrganisation), là où l'organisation est connue.
 */
export function StyleMarque({ theme }: { theme: ThemeOrganisation | null }) {
  if (!theme?.css) return null;
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-css-tags -- feuille Google Fonts choisie dans une liste fermée (R22) */}
      {theme.googleFonts && <link rel="stylesheet" href={theme.googleFonts} />}
      <style data-theme-organisation dangerouslySetInnerHTML={{ __html: theme.css }} />
    </>
  );
}
