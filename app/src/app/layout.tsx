import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { ThemeProvider } from "@/components/theme-provider";
import { SuiviTheme } from "@/components/suivi-theme";
import { HoteConfirmation } from "@/components/ui/confirmation";
import "./globals.css";

// Police locale (Outfit variable, sous-ensemble latin) : plus aucun téléchargement chez Google au build.
const outfit = localFont({
  src: "./polices/outfit-var.woff2",
  weight: "100 900",
  display: "swap",
  variable: "--font-sans",
});

export const metadata: Metadata = {
  title: {
    default: "Battlefield Management",
    template: "%s — Battlefield Management",
  },
  // Description du LOGICIEL (pas de l'entreprise) : statique, aucune lecture en base au build.
  description: "Gestion de clients, chantiers et planification",
  // iPhone « Ajouter à l'écran d'accueil » : ouvre en plein écran, titre court sous l'icône, barre d'état
  // standard (le contenu commence sous l'heure et la batterie). Icône : app/apple-icon.png (Safari ignore le SVG).
  appleWebApp: { capable: true, title: "Battlefield", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Le contenu va jusqu'aux bords de l'écran (encoche, barre d'accueil) : les zones sûres sont gérées par
  // env(safe-area-inset-*) dans l'AppShell. Sans « cover », env() vaut 0 et la barre du bas passait sous la
  // barre d'accueil de l'iPhone en mode application.
  viewportFit: "cover",
  // Valeur de départ (avant hydratation) ; components/suivi-theme.tsx la réaligne sur le thème choisi.
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#faf8f9" },
    { media: "(prefers-color-scheme: dark)", color: "#0e0c0d" },
  ],
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="fr" suppressHydrationWarning className={outfit.variable}>
      <body className="min-h-dvh bg-background font-sans antialiased">
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          {children}
          {/* Notifications + barre du navigateur : suivent le thème choisi, pas celui du système. */}
          <SuiviTheme />
          {/* Socle de design : fenêtre de confirmation commune (confirmer() remplace window.confirm). */}
          <HoteConfirmation />
        </ThemeProvider>
      </body>
    </html>
  );
}
