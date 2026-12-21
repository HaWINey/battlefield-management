import type { Config } from "tailwindcss";
import defaultTheme from "tailwindcss/defaultTheme";

const config: Config = {
  // hover: ne s'applique qu'aux appareils qui ont un vrai survol (souris). Sur iPhone, un toucher laissait l'effet
  // de survol « collé » (ligne de tableau surlignée, bouton teinté) jusqu'au toucher suivant. Ordinateur : inchangé.
  future: { hoverOnlyWhenSupported: true },
  darkMode: ["class"],
  content: [
    "./src/pages/**/*.{ts,tsx}",
    "./src/components/**/*.{ts,tsx}",
    "./src/app/**/*.{ts,tsx}",
  ],
  theme: {
    container: {
      center: true,
      padding: "2rem",
      screens: { "2xl": "1400px" },
    },
    extend: {
      fontFamily: {
        sans: ["var(--font-sans)", ...defaultTheme.fontFamily.sans],
      },
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
          doux: "hsl(var(--destructive-doux) / <alpha-value>)",
          bord: "hsl(var(--destructive-bord) / <alpha-value>)",
        },
        // Socle de design : états (bg-success, bg-warning-doux, border-info-bord…). text-* lit la version -texte.
        success: {
          DEFAULT: "hsl(var(--success) / <alpha-value>)",
          foreground: "hsl(var(--success-foreground))",
          doux: "hsl(var(--success-doux) / <alpha-value>)",
          bord: "hsl(var(--success-bord) / <alpha-value>)",
        },
        warning: {
          DEFAULT: "hsl(var(--warning) / <alpha-value>)",
          foreground: "hsl(var(--warning-foreground))",
          doux: "hsl(var(--warning-doux) / <alpha-value>)",
          bord: "hsl(var(--warning-bord) / <alpha-value>)",
        },
        info: {
          DEFAULT: "hsl(var(--info) / <alpha-value>)",
          foreground: "hsl(var(--info-foreground))",
          doux: "hsl(var(--info-doux) / <alpha-value>)",
          bord: "hsl(var(--info-bord) / <alpha-value>)",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        // Module 13 R19 : anciennes couleurs codées en dur des composants de marque, devenues des jetons
        // (valeurs par défaut = les mêmes couleurs, globals.css ; une autre organisation les reçoit de son thème).
        "marque-fonce": "rgb(var(--marque-fonce) / <alpha-value>)",
        "marque-halo": "rgb(var(--marque-halo) / <alpha-value>)",
        "marque-lueur": "rgb(var(--marque-lueur) / <alpha-value>)",
        // Encre du bandeau : texte du thème (sombre en clair, blanc en sombre), avec opacité (encre/45…).
        encre: "hsl(var(--foreground) / <alpha-value>)",
        "bandeau-de": "rgb(var(--bandeau-de) / <alpha-value>)",
        "bandeau-via": "rgb(var(--bandeau-via) / <alpha-value>)",
        "bandeau-a": "rgb(var(--bandeau-a) / <alpha-value>)",
      },
      // Texte coloré : variantes plus contrastées que les couleurs de fond (habillage
      // « verre »). bg-primary garde --primary ; text-primary lit --primary-texte.
      textColor: {
        primary: {
          DEFAULT: "hsl(var(--primary-texte))",
          foreground: "hsl(var(--primary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive-texte))",
          foreground: "hsl(var(--destructive-foreground))",
        },
        success: {
          DEFAULT: "hsl(var(--success-texte))",
          foreground: "hsl(var(--success-foreground))",
        },
        warning: {
          DEFAULT: "hsl(var(--warning-texte))",
          foreground: "hsl(var(--warning-foreground))",
        },
        info: {
          DEFAULT: "hsl(var(--info-texte))",
          foreground: "hsl(var(--info-foreground))",
        },
      },
      // Socle de design : plancher de 12 px (text-xs) sur les écrans de travail ; text-2xs (11 px) réservé aux pastilles.
      fontSize: {
        "2xs": ["0.6875rem", { lineHeight: "1rem" }],
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      keyframes: {
        "accordion-down": {
          from: { height: "0" },
          to: { height: "var(--radix-accordion-content-height)" },
        },
        "accordion-up": {
          from: { height: "var(--radix-accordion-content-height)" },
          to: { height: "0" },
        },
        "fade-up": {
          from: { opacity: "0", transform: "translateY(8px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        "fade-in": {
          from: { opacity: "0" },
          to: { opacity: "1" },
        },
        "scale-in": {
          from: { opacity: "0", transform: "scale(0.96) translateY(4px)" },
          to: { opacity: "1", transform: "scale(1) translateY(0)" },
        },
      },
      animation: {
        "accordion-down": "accordion-down 0.2s ease-out",
        "accordion-up": "accordion-up 0.2s ease-out",
        "fade-up": "fade-up 0.35s cubic-bezier(0.21, 1.02, 0.73, 1) both",
        "fade-in": "fade-in 0.3s ease-out both",
        "scale-in": "scale-in 0.3s cubic-bezier(0.21, 1.02, 0.73, 1) both",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
};

export default config;
