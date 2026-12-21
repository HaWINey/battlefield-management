import type { MetadataRoute } from "next";
import { getIdentite } from "@/lib/organisation/parametres";
import { organisationConnue } from "@/lib/organisation/contexte";
import { cheminFichierMarque } from "@/lib/marque/marque";

/** Lu à chaque demande : nom et icône de l'organisation de la session (module 13 R21). */
export const dynamic = "force-dynamic";

/** Manifeste de la plateforme (organisation opératrice, ou sans session) — inchangé. */
const PLATEFORME: MetadataRoute.Manifest = {
  name: "Battlefield Management",
  short_name: "Battlefield",
  start_url: "/dashboard",
  display: "standalone",
  background_color: "#0e0c0d",
  theme_color: "#0e0c0d",
  lang: "fr-CA",
  icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  // L5-07 : raccourcis (appui long sur l'icône, Android). start_url reste /dashboard : le manifeste est le même pour
  // tous, et /dashboard renvoie déjà chaque rôle à son accueil (FIELD → /m/jour, permissions.ts) ; hors ligne, le
  // service worker (sw-m.js) ouvre la dernière copie de Ma journée.
  shortcuts: [
    { name: "Ma journée", url: "/m/jour" },
    { name: "Pointer", url: "/pointage" },
    { name: "En cas d'urgence", short_name: "Urgence", url: "/m/urgence" },
    // Vague 18 : reçu du terrain (photo → file du bureau) et planche de widgets du téléphone. Ajoutés APRÈS l'urgence :
    // un lanceur qui n'en montre que 4 garde « En cas d'urgence ».
    { name: "Scanner un reçu", short_name: "Reçu", url: "/m/recu" },
    { name: "Mes widgets", short_name: "Widgets", url: "/m/widgets" },
  ],
};

/**
 * Manifeste de l'application : permet « Ajouter à l'écran d'accueil » (le CRM s'ouvre alors en
 * plein écran comme une app). Sur iPhone, c'est la condition d'Apple pour recevoir les
 * notifications du chat. Organisation non opératrice : son nom et son icône (module 13 R21).
 */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  // Audit M3 (passe 21) : organisation de la SESSION seulement ; sans session (page de connexion, robot), le manifeste
  // de la plateforme directement — avant, getIdentite() retombait sur l'opératrice (même résultat, mais repli implicite).
  const org = await organisationConnue();
  const identite = org ? await getIdentite(org).catch(() => null) : null;
  if (!identite || identite.marque.operatrice) return PLATEFORME;
  const icone = cheminFichierMarque(identite.marque, "icone");
  return {
    ...PLATEFORME,
    name: identite.nom,
    short_name: identite.nom.length <= 12 ? identite.nom : identite.nom.slice(0, 12).trim(),
    icons: icone ? [{ src: icone, sizes: "512x512", type: "image/png" }] : PLATEFORME.icons,
  };
}
