import { notFound } from "next/navigation";
import { prismaOrg } from "@/lib/organisation/db";
import { formatSlotFr } from "@/lib/availability";
import { getIdentite } from "@/lib/organisation/parametres";
import { identiteDeLigne, pageDeLigne } from "@/lib/organisation/page-publique";
import { pageIndisponible } from "@/components/organisation/page-indisponible";
import { documentDuType, lienEnvoiValide } from "@/lib/videotheque/serveur";
import type { MomentVideo } from "@/lib/videotheque/modele";
import { GabaritVideo } from "../../../gabarit-video";
import { Lecteur } from "../../../[leadId]/[sig]/lecteur";
import { LienExterne } from "./lien-externe";

export const dynamic = "force-dynamic";
// Audit M3 : titre au nom de l'organisation de la LIGNE (lien vérifié) ; inconnue → titre neutre (ni 500 ni Exemple).
export async function generateMetadata({ params }: { params: { envoiId: string; sig: string } }) {
  const identite = await identiteDeLigne("EnvoiVideo", "id", params.envoiId, lienEnvoiValide(params.envoiId, params.sig));
  return { title: identite ? `Une vidéo pour vous | ${identite.nom}` : "Une vidéo pour vous", robots: { index: false, follow: false } };
}

const TEXTES: Record<MomentVideo, { surtitre: string; debut: string; accent: string }> = {
  AVANT_RENCONTRE: { surtitre: "Avant notre visite", debut: "préparons notre", accent: "première rencontre" },
  AVANT_TRAVAUX: { surtitre: "Avant le début des travaux", debut: "préparons le", accent: "début de vos travaux" },
  APRES_TRAVAUX: { surtitre: "Travaux terminés", debut: "merci pour votre", accent: "confiance" },
};

/** Page publique d'un envoi de la vidéothèque (lien signé de l'ENVOI : la vidéo est celle choisie à l'envoi). */
async function PageEnvoiOrg({ params }: { params: { envoiId: string; sig: string } }) {
  if (!lienEnvoiValide(params.envoiId, params.sig)) notFound();
  const db = (await prismaOrg()).db;
  const envoi = await db.envoiVideo.findUnique({ where: { id: params.envoiId }, select: { moment: true, titre: true, documentId: true, posterId: true, url: true, leadId: true, projectId: true } });
  if (!envoi) notFound();
  const video = envoi.documentId ? await documentDuType(envoi.documentId, "video/") : null;
  if (!video && !envoi.url) notFound();
  const textes = TEXTES[envoi.moment as MomentVideo] ?? TEXTES.AVANT_RENCONTRE;

  let prenom = "";
  if (envoi.projectId) {
    const p = await db.project.findUnique({ where: { id: envoi.projectId }, select: { client: { select: { name: true } } } });
    prenom = p?.client.name.split(" ")[0] ?? "";
  } else if (envoi.leadId) {
    const l = await db.lead.findUnique({ where: { id: envoi.leadId }, select: { title: true } });
    prenom = l?.title.split(" ")[0] ?? "";
  }
  const rdv =
    envoi.moment === "AVANT_RENCONTRE" && envoi.leadId
      ? await db.appointment.findFirst({ where: { leadId: envoi.leadId, statut: "CONFIRME", dateHeure: { gt: new Date() } }, orderBy: { dateHeure: "asc" }, select: { dateHeure: true } })
      : null;
  const base = `/api/public/rencontre/v/${params.envoiId}/${params.sig}`;
  const titre = (
    <>
      {prenom ? `${prenom}, ${textes.debut}` : textes.debut[0].toUpperCase() + textes.debut.slice(1)} <span className="font-medium text-primary">{textes.accent}</span>
    </>
  );

  return (
    <GabaritVideo identite={await getIdentite()} surtitre={textes.surtitre} titre={titre} sousTitre={rdv ? <>On se voit <strong>{formatSlotFr({ start: rdv.dateHeure, end: rdv.dateHeure })}</strong>.</> : <>{envoi.titre}</>}>
      {video ? (
        <Lecteur src={`${base}/video`} poster={envoi.posterId ? `${base}/poster` : null} compteur={`${base}/vue`} />
      ) : (
        <LienExterne url={envoi.url as string} titre={envoi.titre} compteur={`${base}/vue`} />
      )}
    </GabaritVideo>
  );
}

export default async function PageEnvoi(a0: Parameters<typeof PageEnvoiOrg>[0]) {
  return pageDeLigne("EnvoiVideo", "id", a0.params.envoiId, () => PageEnvoiOrg(a0), pageIndisponible);
}
