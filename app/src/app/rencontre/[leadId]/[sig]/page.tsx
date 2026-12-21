import { notFound } from "next/navigation";
import { prismaOrg } from "@/lib/organisation/db";
import { formatSlotFr } from "@/lib/availability";
import { getIdentite } from "@/lib/organisation/parametres";
import { identiteDeLigne, pageDeLigne } from "@/lib/organisation/page-publique";
import { pageIndisponible } from "@/components/organisation/page-indisponible";
import { documentsVideo, lienVideoValide } from "@/lib/rencontre/video";
import { GabaritVideo } from "../../gabarit-video";
import { Lecteur } from "./lecteur";

export const dynamic = "force-dynamic";
// Audit M3 : titre au nom de l'organisation de la LIGNE (lien vérifié) ; inconnue → titre neutre (ni 500 ni Exemple).
export async function generateMetadata({ params }: { params: { leadId: string; sig: string } }) {
  const identite = await identiteDeLigne("Lead", "id", params.leadId, lienVideoValide(params.leadId, params.sig));
  return { title: identite ? `Préparer notre rencontre | ${identite.nom}` : "Préparer notre rencontre", robots: { index: false, follow: false } };
}

/**
 * Page publique (plan 21) : vidéo « Préparer notre première rencontre », reçue dans le rappel de 24 h. Liens envoyés
 * AVANT la vidéothèque (2026-11-30) ; les nouveaux envois passent par /rencontre/v/<envoi>/<sig>.
 */
async function PageRencontreOrg({ params }: { params: { leadId: string; sig: string } }) {
  if (!lienVideoValide(params.leadId, params.sig)) notFound();
  const db = (await prismaOrg()).db;
  const lead = await db.lead.findUnique({ where: { id: params.leadId }, select: { title: true, archivedAt: true } });
  if (!lead || lead.archivedAt) notFound();
  const { video, poster } = await documentsVideo();
  if (!video) notFound();
  const rdv = await db.appointment.findFirst({ where: { leadId: params.leadId, statut: "CONFIRME", dateHeure: { gt: new Date() } }, orderBy: { dateHeure: "asc" }, select: { dateHeure: true } });
  const base = `/api/public/rencontre/${params.leadId}/${params.sig}`;
  const prenom = lead.title.split(" ")[0];

  return (
    <GabaritVideo identite={await getIdentite()}
      surtitre="Avant notre visite"
      titre={<>{prenom}, préparons notre <span className="font-medium text-primary">première rencontre</span></>}
      sousTitre={rdv ? <>On se voit <strong>{formatSlotFr({ start: rdv.dateHeure, end: rdv.dateHeure })}</strong>.</> : undefined}
    >
      <Lecteur src={`${base}/video`} poster={poster ? `${base}/poster` : null} compteur={`${base}/vue`} />
    </GabaritVideo>
  );
}

export default async function PageRencontre(a0: Parameters<typeof PageRencontreOrg>[0]) {
  return pageDeLigne("Lead", "id", a0.params.leadId, () => PageRencontreOrg(a0), pageIndisponible);
}
