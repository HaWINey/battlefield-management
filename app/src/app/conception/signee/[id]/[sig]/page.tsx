import { notFound } from "next/navigation";
import localFont from "next/font/local";
import { dansOrgDeLigne } from "@/lib/organisation/ligne";
import { pageIndisponible } from "@/components/organisation/page-indisponible";
import { avenantDeCle } from "@/lib/configurateur-3d/signee";
import { chargerConceptionSignee, libelleConceptionSignee, verifierConceptionSignee } from "@/lib/configurateur-3d/serveur/signature";
import { marquePageConfigurateur } from "@/lib/configurateur-3d/serveur/marque-page";
import { VisionneuseConfigurateur } from "@/components/configurateur/visionneuse";

const montserrat = localFont({ src: "../../../../soumission/marque/montserrat-var.woff2", weight: "100 900", display: "swap", variable: "--font-marque" });

export const dynamic = "force-dynamic";
export const metadata = { title: "Conception 3D de référence", robots: { index: false, follow: false } };

/**
 * Conception 3D de référence d'une soumission signée (I1) : la version figée à la signature et ses choix, en LECTURE
 * SEULE (lien signé HMAC de la soumission, depuis la page de signature et la fiche projet). Aucune action.
 */
async function PageOrg({ params }: { params: { id: string; sig: string } }) {
  const c = await chargerConceptionSignee(params.id, params.sig);
  if (!c) notFound();
  const { marque, operatrice } = await marquePageConfigurateur();
  const le = c.signeeLe.toLocaleDateString("fr-CA", { timeZone: "America/Toronto", day: "numeric", month: "long", year: "numeric" });
  return (
    <div className={operatrice ? montserrat.variable : undefined}>
      <VisionneuseConfigurateur scene={{ ...c.scene, client: { ...c.scene.client, sousTitre: libelleConceptionSignee(c.version) } }} catalogue={c.catalogue} choix={c.choix} marque={marque}
        recap={c.recap} titreRecap="Vos choix" mention={c.avenant ? `Version ${c.version}, devenue la référence à la signature de l'avenant ${c.numero} le ${le}.` : `Version ${c.version}, figée à la signature de la soumission ${c.numero} le ${le}.`} />
    </div>
  );
}

export default async function PageConceptionSignee(a0: { params: { id: string; sig: string } }) {
  if (!verifierConceptionSignee(a0.params.id, a0.params.sig)) notFound();
  const av = avenantDeCle(a0.params.id);
  return av
    ? dansOrgDeLigne("ConfigurateurSignature", "changeOrderId", av, () => PageOrg(a0), pageIndisponible)
    : dansOrgDeLigne("ConfigurateurSignature", "quoteId", a0.params.id, () => PageOrg(a0), pageIndisponible);
}
