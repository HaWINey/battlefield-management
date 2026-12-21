import { prismaOrg } from "@/lib/organisation/db";
import { requireUser, isOfficeOrAbove, canEditFinance } from "@/lib/session";
import { etatsProjets } from "@/lib/projects/tableau";
import { pastillesSante } from "@/lib/projects/sante";
import { ignorerErreur } from "@/lib/journal";
import { filtreProjetsVisibles } from "@/lib/securite/permissions";
import { getClientsForProjectForm, getUsersForSelect } from "@/lib/queries";
import { AlertTriangle, CalendarClock, CheckCircle2, HardHat } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { ProjectForm } from "./project-form";
import { ProjectsTable, type ProjectRow } from "./projects-table";
import { demarrageActif } from "@/lib/projects/sans-soumission";
import { DepuisSoumission, type SoumissionAcceptee } from "@/components/projets-liste/depuis-soumission";

export default async function ProjetsPage({ searchParams = {} }: { searchParams?: { filtre?: string | string[]; tri?: string | string[] } }) {
  const { db } = await prismaOrg();
  const user = await requireUser();
  const canEdit = isOfficeOrAbove(user.role);

  const [projects, clients, users, soumissions] = await Promise.all([
    db.project.findMany({
      where: filtreProjetsVisibles(user),
      orderBy: { updatedAt: "desc" },
      include: { client: true, responsable: { select: { name: true } } },
    }),
    canEdit ? getClientsForProjectForm() : Promise.resolve([]),
    canEdit ? getUsersForSelect() : Promise.resolve([]),
    // « Depuis une soumission » : soumissions acceptées sans projet, si la fonction Démarrage de projet est active.
    canEdit && (await demarrageActif())
      ? db.quote.findMany({
          where: { status: "ACCEPTE", projectId: null },
          orderBy: { signedAt: "desc" },
          take: 100,
          select: { id: true, numero: true, titre: true, signedAt: true, total: true, client: { select: { name: true } }, lead: { select: { title: true } } },
        })
      : Promise.resolve(null),
  ]);

  // Où en est chaque projet : étape, avancée, prochaine action, alertes (lib/projects/tableau.ts).
  // Pastille de santé (projets actifs non archivés) : lue au mieux, la liste s'affiche même si elle échoue.
  const [etats, santes] = await Promise.all([
    etatsProjets(projects.map((p) => p.id)),
    pastillesSante(projects.filter((p) => !p.archivedAt && (p.status === "PLANIFIE" || p.status === "EN_COURS")).map((p) => p.id)).catch((e: unknown) => {
      ignorerErreur("projets")(e);
      return new Map<string, { niveau: "vert" | "jaune" | "rouge"; raisons: string[] }>();
    }),
  ]);
  const finance = canEditFinance(user.role);
  const acceptees: SoumissionAcceptee[] | null = soumissions
    ? soumissions.map((q) => ({ id: q.id, numero: q.numero, titre: q.titre, client: q.client?.name ?? q.lead?.title ?? null, signeeLe: q.signedAt ? q.signedAt.toISOString().slice(0, 10) : null, total: finance ? Number(q.total) : null }))
    : null;
  const rows: ProjectRow[] = projects.map((p) => {
    const e = etats.get(p.id);
    return {
    id: p.id,
    name: p.name,
    clientId: p.clientId,
    clientName: p.client.name,
    status: p.status,
    city: p.city,
    dateFin: p.dateFin ? p.dateFin.toISOString() : null,
    // Coût prévu : rôles des finances seulement (L2B-06 : le chargé de projet ne voit pas les montants).
    budget: finance && p.budget ? Number(p.budget) : null,
    paye: p.paye,
    updatedAt: p.updatedAt.toISOString(),
    responsableId: p.responsableId,
    responsable: p.responsable?.name ?? null,
    attenteDe: p.attenteDe,
    attenteDepuis: p.attenteDepuis?.toISOString() ?? null,
    priorite: p.priorite,
    dateDebut: p.dateDebut ? p.dateDebut.toISOString() : null,
    archive: !!p.archivedAt,
    etape: e?.etape ?? "A_PLANIFIER",
    libelleEtape: e?.libelle ?? "—",
    detailEtape: e?.detail ?? null,
    avancee: e?.avancee ?? 0,
    avanceeSource: e?.avanceeSource ?? "taches",
    enRetard: e?.enRetard ?? false,
    prochaine: e?.prochaine ?? null,
    alertes: e?.alertes ?? [],
    revenuHT: finance ? e?.revenuHT ?? null : null,
    coutPrevu: finance ? e?.coutPrevu ?? null : null,
    margePrevue: finance ? e?.margePrevue ?? null : null,
    supprimable: e?.supprimable ?? false,
    sante: santes.get(p.id) ? { niveau: santes.get(p.id)!.niveau, raisons: santes.get(p.id)!.raisons } : null,
    raisonNonSupprimable: e?.raisonNonSupprimable ?? null,
    };
  });

  const vivants = rows.filter((p) => !p.archive);
  const compte = (...etapes: string[]) => vivants.filter((p) => etapes.includes(p.etape)).length;
  const enRetard = vivants.filter((p) => p.enRetard).length;
  const avecAlerte = vivants.filter((p) => p.alertes.length > 0).length;

  return (
    <div>
      <PageHeader
        title="Projets / Chantiers"
        eyebrow="Chantiers"
        description={`${vivants.length} projet(s)${rows.length > vivants.length ? ` · ${rows.length - vivants.length} archivé(s)` : ""}`}
        stats={[
          { label: "En chantier", valeur: compte("EN_CHANTIER", "A_CLOTURER"), icone: <HardHat /> },
          { label: "À démarrer", valeur: compte("PRET", "DEPOT_ATTENDU", "DATE_A_CONFIRMER", "MATERIEL_A_COMMANDER", "A_PLANIFIER"), icone: <CalendarClock /> },
          { label: "Avec alerte", valeur: avecAlerte, icone: <AlertTriangle />, alerte: avecAlerte > 0 || enRetard > 0 },
          { label: "À facturer / encaisser", valeur: compte("A_FACTURER", "A_ENCAISSER"), icone: <CheckCircle2 />, positif: compte("A_FACTURER", "A_ENCAISSER") === 0 },
        ]}
      >
        {acceptees && <DepuisSoumission soumissions={acceptees} />}
        {/* data-nouveau-projet : la touche « n » de la liste clique ce bouton (raccourcis de projects-table.tsx). */}
        {canEdit && <span data-nouveau-projet className="contents"><ProjectForm clients={clients} users={users} /></span>}
      </PageHeader>
      <ProjectsTable adresse={{ filtre: searchParams.filtre, tri: searchParams.tri }} moi={user.id} projects={rows} peutModifier={canEdit} finance={finance} membres={users} clients={clients.map((c) => ({ id: c.id, label: c.label }))} />
    </div>
  );
}
