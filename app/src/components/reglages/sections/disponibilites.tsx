// Disponibilités : objectif de l'IA des nouveaux leads, rappels au client, vidéothèque (vidéos au client), plages des visites et heures d'appel proposées par l'IA (même composant que Planification → Agenda).
import { prismaOrg } from "@/lib/organisation/db";
import { requireRole } from "@/lib/session";
import { AvailabilityManager } from "@/app/(app)/agenda/availability-manager";
import { DeplacementsManager } from "@/app/(app)/planification/deplacements-manager";
import { lireConfigDeplacements } from "@/lib/deplacements/config";
import { IaLeadsManager } from "@/app/(app)/agenda/ia-leads-manager";
import { lireObjectifIa } from "@/lib/ia-leads/objectif-reglage";
import { lireHeuresRappel } from "@/lib/jobs/rappels-delais-reglage";
import { VideothequeManager } from "@/app/(app)/agenda/videotheque-manager";
import { lireHistoriqueOrg, lireMessagesOrg, lireVideothequeOrg, statsCasesOrg } from "@/lib/videotheque/serveur";
import { getUsersForSelect } from "@/lib/queries";
import { colorFromId } from "@/lib/utils";

export default async function SectionDisponibilites() {
  await requireRole("SUPERADMIN", "ADMIN", "OFFICE");
  const db = (await prismaOrg()).db;
  const fichiers = (prefixe: string) =>
    db.document.findMany({ where: { type: { startsWith: prefixe }, leadId: null, clientId: null, projectId: null }, orderBy: { createdAt: "desc" }, take: 100, select: { id: true, nom: true } });
  const [equipeBrute, rules, deplacements, objectif, rappelsVisite, rappelsAppel, videotheque, videos, images, statsVideo, historiqueVideo, messagesVideo] = await Promise.all([
    getUsersForSelect(),
    db.availabilityRule.findMany({ orderBy: [{ jourSemaine: "asc" }, { heureDebut: "asc" }] }),
    lireConfigDeplacements(),
    lireObjectifIa(),
    lireHeuresRappel("visite"),
    lireHeuresRappel("appel"),
    lireVideothequeOrg(),
    fichiers("video/"),
    fichiers("image/"),
    statsCasesOrg(),
    lireHistoriqueOrg(),
    lireMessagesOrg(),
  ]);
  // Vidéos déjà choisies mais rangées ailleurs (fiche d'un lead, d'un projet…) : gardées dans les listes.
  const choisis = Object.values(videotheque.cases).flatMap((c) => [c?.documentId, c?.posterId]).filter((x): x is string => !!x);
  const manquants = choisis.filter((id) => !videos.some((f) => f.id === id) && !images.some((f) => f.id === id));
  const autres = manquants.length ? await db.document.findMany({ where: { id: { in: manquants } }, select: { id: true, nom: true, type: true } }) : [];
  const videosChoix = [...videos, ...autres.filter((d) => (d.type ?? "").startsWith("video/")).map(({ id, nom }) => ({ id, nom }))];
  const imagesChoix = [...images, ...autres.filter((d) => (d.type ?? "").startsWith("image/")).map(({ id, nom }) => ({ id, nom }))];
  return (
    <div className="max-w-2xl space-y-6">
      <IaLeadsManager objectif={objectif} rappelsVisite={rappelsVisite} rappelsAppel={rappelsAppel} />
      <VideothequeManager cases={videotheque.cases} joursAvantDebut={videotheque.joursAvantDebut} joursApresFin={videotheque.joursApresFin} videos={videosChoix} images={imagesChoix} stats={statsVideo} historique={historiqueVideo} messages={messagesVideo} />
      <AvailabilityManager rules={rules} equipe={equipeBrute.map((u) => ({ id: u.id, nom: u.label, couleur: colorFromId(u.id) }))} />
      <DeplacementsManager config={deplacements} />
    </div>
  );
}
