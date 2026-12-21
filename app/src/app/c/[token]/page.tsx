import { notFound } from "next/navigation";
import localFont from "next/font/local";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { pageIndisponible } from "@/components/organisation/page-indisponible";
import { piecesDuLien, resoudreToken } from "@/lib/configurateur-3d/serveur/flux";
import { captureDeVersion, catalogueOrg } from "@/lib/configurateur-3d/serveur/service";
import { catalogueClient, sceneClient } from "@/lib/configurateur-3d/scene/client";
import { vueDepartClient } from "@/lib/configurateur-3d/scene/menu-client";
import { PageClientConfigurateur } from "@/components/configurateur/page-client";
import { marquePageConfigurateur } from "@/lib/configurateur-3d/serveur/marque-page";
import { brouillonPublicDe } from "@/lib/configurateur-3d/serveur/brouillon";

const montserrat = localFont({ src: "../../soumission/marque/montserrat-var.woff2", weight: "100 900", display: "swap", variable: "--font-marque" });

export const dynamic = "force-dynamic";
export async function generateMetadata() {
  return { title: "Votre projet en 3D", robots: { index: false, follow: false } };
}

/**
 * Page publique du configurateur 3D : la version FIGÉE de la scène, les zones offertes au client et les finis offerts.
 * Jamais de prix, de produit, de fournisseur ni de note interne. Lien = jeton aléatoire, révocable, expirant.
 */
async function PageOrg({ params }: { params: { token: string } }) {
  const r = await resoudreToken(params.token);
  if (!r) notFound();
  const { marque, operatrice } = await marquePageConfigurateur();
  const catalogue = catalogueClient(r.scene, await catalogueOrg({ clientSeulement: true })).map((f) => ({
    ...f,
    imageUrl: f.imageUrl ? f.imageUrl.replace(/^\/api\/files\//, `/api/public/configurateur/${encodeURIComponent(params.token)}/echantillon/`) : null,
  }));
  const vue1 = vueDepartClient(r.scene);
  const apercu = vue1 && (await captureDeVersion(r.partage.configurateurId, vue1.id, r.partage.versionFigee).catch(() => null))
    ? `/api/public/configurateur/${encodeURIComponent(params.token)}/apercu` : null;
  const dejaEnvoye = r.partage.configurateur.statut === "CHOIX_RECUS";
  // autres pièces du même client partagées (cuisine + salle de bain…) : sélecteur « Vos pièces »
  const pieces = await piecesDuLien(r).catch(() => []);
  return (
    <div className={operatrice ? montserrat.variable : undefined}>
      <PageClientConfigurateur token={params.token} scene={sceneClient(r.scene)} catalogue={catalogue} marque={marque} dejaEnvoye={dejaEnvoye} apercu={apercu} pieces={pieces} brouillon={brouillonPublicDe(r.partage)} />
    </div>
  );
}

export default async function PageConfigurateurClient(a0: { params: { token: string } }) {
  return dansOrgDeLigne("ConfigurateurPartage", "token", a0.params.token, () => PageOrg(a0), pageIndisponible);
}
