/**
 * Image de marque des pages publiques du configurateur (page client /c/<jeton>, visionneuses /conception/…) :
 * opératrice = identité OPERATRICE (logo intégré, couleurs d'origine), autres organisations = leur thème.
 * La police Montserrat de l'opératrice est chargée par chaque page (next/font exige un appel au niveau du module).
 */
import { getIdentite } from "@/lib/organisation/parametres";
import { urlFichierMarque } from "@/lib/marque/serveur";
import type { MarqueClient } from "@/components/configurateur/page-client";
import { LOGO_SVG, LOGO_VIEWBOX } from "@/app/soumission/marque/logo";

/** Éclaircit une couleur #RRGGBB vers le blanc (t = 0..1). */
export function eclaircir(hex: string, t: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return "#f8e9ed";
  const n = parseInt(m[1], 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(v + (255 - v) * t));
  return `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

export async function marquePageConfigurateur(): Promise<{ marque: MarqueClient; operatrice: boolean }> {
  const identite = await getIdentite();
  const m = identite.marque;
  const pied = [identite.nom, identite.rbq, identite.site].filter(Boolean).join(" · ");
  const marque: MarqueClient = m.operatrice
    ? {
        nom: identite.nom, logoTexte: "OPERATRICE", logoSvg: m.logosIntegres ? { svg: LOGO_SVG, viewBox: LOGO_VIEWBOX } : null,
        logoUrl: m.logosIntegres ? null : urlFichierMarque(m, "logo"),
        couleurs: { ink: "#1a1718", bg: "#faf8f6", accent: "#b23a58", accentLeger: "#f8e9ed", ligne: "#e4dcd8", attenue: "#6b6164" },
        police: "var(--font-marque)",
        pied,
      }
    : {
        nom: identite.nom, logoUrl: urlFichierMarque(m, "logo"),
        couleurs: { ink: "#1a1718", bg: "#faf9f7", accent: m.primaire, accentLeger: m.nuances.lavis ?? eclaircir(m.primaire, 0.88), ligne: "#e4e0dc", attenue: "#6b6466" },
        police: m.policeTexte ?? undefined,
        pied,
      };
  return { marque, operatrice: !!m.operatrice };
}
