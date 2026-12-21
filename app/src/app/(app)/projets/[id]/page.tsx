import { notFound } from "next/navigation";
import { ConceptionSigneeProjet } from "@/components/configurateur/conception-signee-projet";
import { ApresVenteProjet } from "@/components/configurateur/apres-vente-projet";
import { LienAdresse } from "@/components/liens-contact";
import { getIdentite } from "@/lib/organisation/parametres";
import Link from "next/link";
import { filtreProjetsVisibles } from "@/lib/securite/permissions";
import { MapPin, User as UserIcon, CalendarRange, DollarSign, FileDown } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId, prismaPourOrg } from "@/lib/organisation/contexte";
import { requireUser, isOfficeOrAbove, canEditFinance } from "@/lib/session";
import { ignorerErreur } from "@/lib/journal";
import { LIBELLE_MO_EMPLOYES, LIBELLE_MO_FORFAIT, coutHeuresEmploye } from "@/lib/projects/main-oeuvre";
import { getClientsForProjectForm, getUsersForSelect } from "@/lib/queries";
import { getProjectSchedule } from "@/lib/schedule-data";
import { toTodoItem, todoLinkInclude } from "@/lib/todo-data";
import {
  projectStatusLabel,
  projectStatusVariant,
  quoteStatusLabel,
  quoteStatusVariant,
} from "@/lib/labels";
import { invoiceStatutLabel, invoiceStatutVariant, billStatutLabel } from "@/lib/accounting/labels";
import { formatCAD, formatDate } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { NouvelleDemandeService } from "@/components/service/nouvelle-demande";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AddNoteForm } from "@/components/add-note-form";
import { SupprimerProjet } from "./supprimer-projet";
import { FusionDialogue } from "./fusion-dialogue";
import type { Project } from "@prisma/client";
import { DocumentsPanel } from "@/components/documents-panel";
import { ProjectTimeline, type TimelineEvent } from "@/components/project-timeline";
import { ScheduleBoard } from "@/components/gantt/schedule-board";
import { TodoQuickAdd } from "@/components/todos/todo-quick-add";
import { TodoList } from "@/components/todos/todo-list";
import { AuditTrail } from "@/components/audit-trail";
import { ProductiviteTaches, type LigneProductivite } from "./productivite";
import { GeofenceSetup } from "@/components/timeclock/geofence-setup";
import { ProjectForm } from "../project-form";
import { addProjectActivity, setProjetResponsable, setProjetSuivi, setProjetAttente, setProjetPriorite } from "../actions";
import { ProjectQuoteUpload, QuotePdfReplaceButton } from "./project-quote-upload";
import { ProjectClosing } from "./project-closing";
import { ProjectCosts } from "./project-costs";
import { CockpitProjet } from "./cockpit";
import { calculerProjection, prochaineEcheance } from "@/lib/projects/projection";
import { factureEncaisse, lireSeuilEcart, postesDeComparaison } from "@/lib/projects/projection-donnees";
import { TableauPrevuReel } from "@/components/prevu-reel";
import { prevuReelProjet } from "@/lib/prevu-reel";
import { lireBudgetProjet } from "@/lib/projects/budget";
import { engageParPosteProjet, lireBonsProjet } from "@/lib/achats/bons";
import { BonsCommande } from "./bons-commande";
import { revenuProjet } from "@/lib/projects/revenu";
import { etatsProjets } from "@/lib/projects/tableau";
import { jalonsProjet } from "@/lib/projects/jalons";
import { EtatDuProjet } from "@/components/projet-etat";
import { ARetenir } from "@/components/a-retenir";
import { CarteConditionsDebut } from "@/components/conditions-debut/carte";
import { CarteBillets } from "@/components/billets/carte";
import { AujourdhuiChantier } from "@/components/terrain/aujourdhui-chantier";
import { AvenantsProjet, DeficiencesProjet } from "@/components/terrain/projet-terrain";
import { SanteDuProjet } from "@/components/sante-projets/sante-projet";
import { ClotureGuidee } from "@/components/sante-projets/cloture-guidee";
import { BilanProjet } from "@/components/sante-projets/bilan-projet";
import { SuiviClient } from "@/components/client-projet/suivi-client";
import { Versements } from "@/components/client-projet/versements";
import { AvisClient } from "@/components/client-projet/avis-client";
import { ConversationChantier } from "@/components/conversation-chantier";
import { PayeParClient } from "@/components/virements-clients/paye-par-client";
import { BoutonEnRoute } from "@/components/en-route";
import { lireARetenir } from "@/lib/projects/a-retenir";
import { suiviCoutsProjet } from "@/lib/projects/suivi-couts";
import { SuiviDesCouts } from "@/components/suivi-couts";
import { ProgrammeChantier } from "@/components/programme-chantier";
import { plusJours } from "@/lib/projects/calendrier";
import { ModifierPrevu } from "@/components/budget-projet";
import { Scale } from "lucide-react";
import { libelleDevis } from "@/lib/devis-titre";
import { arbreDossierAttitre, donneesCarteProjet } from "@/lib/portail/operatrice";
import { SousTraitantsCarte } from "./sous-traitants-carte";
import { FichesCarte } from "../../fiches/fiches-carte";
import { RendusProjet } from "@/components/rendus/rendus-projet";
import { hasFeature } from "@/lib/acces/droits";
import { ChoixAttente, ChoixPriorite, ChoixResponsable, ChoixSuivi } from "@/components/reglages-rapides";
import { suiviOuvert } from "@/lib/reglages-rapides";
import { can } from "@/lib/securite/permissions";
import { demarrageActif } from "@/lib/projects/sans-soumission";
import { deroulementProjet, lirePlanProjet, totalReelAchats } from "@/lib/projects/lecture";
import { jourQuebec } from "@/lib/projects/calendrier";
import { jourEcheance } from "@/lib/jour-echeance";
import { PlansProjet } from "@/components/plans-projet/plans-projet";
import { VideosClient } from "@/components/videotheque/videos-client";
import { OngletDemarrage } from "@/components/demarrage-projet/onglet-demarrage";
import { ListeAchat } from "@/components/demarrage-projet/liste-achat";
import { Equipement } from "@/components/demarrage-projet/equipement";
import { Deroulement } from "@/components/demarrage-projet/deroulement";
import { SelectionsProjet } from "@/components/selections/selections-projet";

/** Lecture « au mieux » de la fiche : un échec est journalisé (L2B-12, au lieu d'être avalé) et la section se masque. */
function auMieux<T, D>(p: Promise<T>, defaut: D): Promise<T | D> {
  return p.catch((e: unknown): D => {
    ignorerErreur("projets")(e);
    return defaut;
  });
}

/** Onglets qu'un lien peut ouvrir directement (`?onglet=`, ex. tableau de bord → liste d'achat). */
const ONGLETS = ["resume", "travaux", "achats", "argent", "dossier"];
/** Anciens onglets (11 avant le regroupement du 2026-11-30) et sections : un lien `?onglet=demarrage` ouvre « Travaux ». */
const ONGLET_DE: Record<string, string> = {
  chronologie: "resume", activite: "resume", echeancier: "travaux", demarrage: "travaux", taches: "travaux", pointage: "travaux",
  devis: "argent", factures: "argent", documents: "dossier", historique: "dossier",
};

/** Le formulaire ne reçoit que les champs du projet (sans client, activités, tâches, employés…) : rien de plus n'est
 *  envoyé au navigateur (L1-05). */
function projetPourFormulaire(
  p: Project & { client: unknown; lead: unknown; responsable: unknown; quotes: unknown; activities: unknown; todos: unknown },
): Project {
  const { client, lead, responsable, quotes, activities, todos, ...champs } = p;
  return champs;
}

export default async function ProjectDetailPage({ params, searchParams }: { params: { id: string }; searchParams?: { onglet?: string } }) {
  const { db } = await prismaOrg();
  const user = await requireUser();
  // L2B-06 : gestes de chantier = rôles « projets » en écriture (bureau ET chargé de projet, celui-ci sur SES projets :
  // le projet n'est trouvé que s'il en est le responsable). Restent au bureau : modifier le projet (client, budget),
  // supprimer, partager avec les sous-traitants, devis, paiement, demande d'avis, géorepérage.
  const canEdit = can(user, "ecrire", "projets");
  const bureau = isOfficeOrAbove(user.role);

  const project = await db.project.findFirst({
    where: { id: params.id, ...filtreProjetsVisibles(user) },
    include: {
      client: true,
      lead: true,
      // Employés : le nom seulement (jamais l'objet User complet, qui contient l'empreinte du mot de passe — L1-05).
      responsable: { select: { id: true, name: true } },
      quotes: { orderBy: { createdAt: "desc" } },
      activities: { orderBy: { createdAt: "desc" }, include: { user: { select: { id: true, name: true } } } },
      todos: { orderBy: [{ statut: "asc" }, { echeance: "asc" }], include: todoLinkInclude },
    },
  });
  if (!project) notFound();
  const showFinance = canEditFinance(user.role);
  const idProjet = project.id;
  // Documents de la fiche : ceux du projet ET ceux du dossier attitré « Partagé avec les sous-traitants »
  // (un document déposé directement dans ce dossier apparaît ici aussi, avec la pastille « Partagé »).
  const chargerDocuments = async () => {
    const arbrePartage = await arbreDossierAttitre(idProjet);
    const docs = await db.document.findMany({
      where: arbrePartage.length ? { OR: [{ projectId: idProjet }, { folderId: { in: arbrePartage } }] } : { projectId: idProjet },
      orderBy: { createdAt: "desc" },
      include: { uploadedBy: { select: { id: true, name: true } } },
    });
    return docs.map((d) => ({ ...d, partage: !!d.folderId && arbrePartage.includes(d.folderId) }));
  };

  // Toutes les lectures de la fiche partent ENSEMBLE (avant : une dizaine d'attentes l'une après l'autre).
  // portailSt = portail des sous-traitants : qui a accès à ce projet (bureau seulement).
  // prevuReel = prévu (soumission IA / budget) vs réel — ce que la Soumission IA apprend.
  // Module 16 — démarrage de projet : rien de neuf à l'écran si la fonction n'est pas active pour l'entreprise.
  // Gestes du module (actions « demarrage-projet », roles « projets » en écriture : bureau et chargé de projet).
  const gereDemarrage = can(user, "ecrire", "projets");
  // L10-06 : prévu vs réel calculé UNE fois (avant : la page, le budget interne et le suivi des coûts le recalculaient
  // chacun) et lectures indépendantes en une seule vague (avant : 6 attentes l'une après l'autre).
  const prevuReelLu = showFinance ? auMieux(prevuReelProjet(idProjet), null) : Promise.resolve(null);
  const [
    [demarrage, suivi, budgetInterne, revenu, etatDuProjet, jalons, seuilEcart, bonsProjet, engageProjet],
    [suiviProjet, documents, portailSt, tachesV2, facteursEstim, prevuReel, fichesIncluses, identite, [schedule, resources, users, clients, timeEntries, bills, expenses, invoices]],
  ] = await Promise.all([
  Promise.all([
    demarrageActif().then((actif) => (actif ? chargerDemarrage(idProjet, { gere: gereDemarrage, finance: showFinance }) : null)),
    // Suivi du coût jour par jour (graphique et tableau de l'onglet Argent) : rôles des finances.
    showFinance ? auMieux(suiviCoutsProjet(idProjet, new Date(), prevuReelLu), null) : Promise.resolve(null),
    // Budget interne par poste (bouton « Modifier le prévu » de la carte Prévu vs réel) : rôles des finances.
    showFinance ? auMieux(lireBudgetProjet(idProjet, prevuReelLu), null) : Promise.resolve(null),
    // Revenu = factures clients, sinon soumission acceptée + avenants (lib/projects/revenu.ts). JAMAIS Project.budget,
    // qui vaut le coût prévu dès qu'un budget interne existe.
    showFinance ? revenuProjet(idProjet) : Promise.resolve(null),
    // Où on en est (étape, avancée, prochaine action, alertes) et frise des jalons, en haut de la fiche.
    auMieux(etatsProjets([idProjet]).then((m) => m.get(idProjet) ?? null), null),
    auMieux(jalonsProjet(idProjet), []),
    showFinance ? auMieux(lireSeuilEcart(), undefined) : Promise.resolve(undefined),
    // Bons de commande (L6-03, onglet Achats) et leur engagé non facturé par poste (cockpit).
    gereDemarrage || showFinance ? auMieux(lireBonsProjet(idProjet), []) : Promise.resolve([]),
    showFinance ? auMieux(engageParPosteProjet(idProjet), undefined) : Promise.resolve(undefined),
  ]),
  Promise.all([
    canEdit ? suiviOuvert({ projectId: idProjet }) : Promise.resolve(null),
    chargerDocuments(),
    bureau ? donneesCarteProjet(idProjet) : Promise.resolve(null),
    // R34–R36 — Tâches issues d'une estimation V2 : heures pointées sur la tâche vs prévues ; quantité réalisée.
    canEdit ? db.scheduleTask.findMany({ where: { projectId: idProjet, workTaskCode: { not: null } }, orderBy: { ordre: "asc" } }) : Promise.resolve([]),
    canEdit ? db.estimateFactor.findMany({ orderBy: { nom: "asc" }, select: { code: true, nom: true, choix: true } }) : Promise.resolve([]),
    prevuReelLu,
    bureau ? getOrgId().then((o) => hasFeature(o, "fiches")) : Promise.resolve(false),
    bureau ? getIdentite() : Promise.resolve(null),
    Promise.all([

    getProjectSchedule(project.id),
    db.resource.findMany({ where: { actif: true }, orderBy: { nom: "asc" } }),
    canEdit ? getUsersForSelect() : Promise.resolve([]),
    bureau ? getClientsForProjectForm() : Promise.resolve([]),
    db.timeClockEntry.findMany({
      where: { projectId: project.id, clockOut: { not: null } },
      include: { resource: true },
    }),
    prismaPourOrg(prisma, await getOrgId()).bill.findMany({
      where: { projectId: project.id, statut: { not: "BROUILLON" } },
      select: { id: true, numero: true, date: true, sousTotal: true, statut: true, vendor: { select: { nom: true } } },
      orderBy: { date: "desc" },
    }),
    prismaPourOrg(prisma, await getOrgId()).expense.findMany({
      where: { projectId: project.id },
      select: { id: true, numero: true, date: true, montant: true, vendor: { select: { nom: true } } },
      orderBy: { date: "desc" },
    }),
    prismaPourOrg(prisma, await getOrgId()).invoice.findMany({
      where: { projectId: project.id },
      select: { id: true, numero: true, date: true, total: true, statut: true, dateEcheance: true, payments: { where: { sens: "RECU" }, select: { montant: true } } },
      orderBy: { date: "desc" },
    }),
    ]),
  ]),
  ]);
  const noteSuiviProjet = suiviProjet?.description?.startsWith(`${project.name} — `) ? suiviProjet.description.slice(project.name.length + 3) : null;

  // Coût de main-d'œuvre = heures × coût horaire de chaque employé, par employé (avec lien fiche). Règle des « coûts
  // réels » ; le suivi au fil des jours et le prévu vs réel comptent 65 $/h (Q-1 en attente, lib/projects/main-oeuvre.ts).
  const laborByEmp = new Map<string, { id: string; nom: string; heures: number; cost: number }>();
  let laborHeures = 0;
  let laborCost = 0;
  for (const e of timeEntries) {
    const h = e.heuresTravaillees ? Number(e.heuresTravaillees) : 0;
    const c = coutHeuresEmploye(h, e.resource.coutHoraire != null ? Number(e.resource.coutHoraire) : null);
    laborHeures += h;
    laborCost += c;
    const cur = laborByEmp.get(e.resourceId) ?? { id: e.resourceId, nom: e.resource.nom, heures: 0, cost: 0 };
    cur.heures += h;
    cur.cost += c;
    laborByEmp.set(e.resourceId, cur);
  }
  const laborRows = Array.from(laborByEmp.values()).sort((a, b) => a.nom.localeCompare(b.nom));

  const heuresParTache = new Map<string, number>();
  for (const e of timeEntries) if (e.taskId) heuresParTache.set(e.taskId, (heuresParTache.get(e.taskId) ?? 0) + Number(e.heuresTravaillees ?? 0));
  const lignesProductivite: LigneProductivite[] = tachesV2.map((t) => ({
    id: t.id, nom: t.nom, unite: t.unite ?? "", quantitePrevue: t.quantitePrevue === null ? null : Number(t.quantitePrevue), heuresPrevues: t.heuresPrevues === null ? null : Number(t.heuresPrevues),
    heuresPointees: Math.round((heuresParTache.get(t.id) ?? 0) * 100) / 100, quantiteRealisee: t.quantiteRealisee === null ? null : Number(t.quantiteRealisee), terminee: !!t.termineeLe, facteurs: t.facteursRencontres,
  }));
  const heuresSansTache = Math.round(timeEntries.filter((e) => !e.taskId).reduce((s, e) => s + Number(e.heuresTravaillees ?? 0), 0) * 100) / 100;

  // Chronologie : photos + documents + notes fusionnés en un seul fil.
  const timelineEvents: TimelineEvent[] = [
    ...documents.map((d): TimelineEvent => ({
      id: d.id,
      partage: d.partage,
      categorie: d.categorie,
      kind: d.type?.startsWith("image/") ? "photo" : "document",
      // Photos : date de prise de vue (EXIF ou corrigée) avant date d'upload.
      date: (d.prisLe ?? d.createdAt).toISOString(),
      title: d.nom,
      userName: d.uploadedBy?.name ?? null,
      note: d.note,
    })),
    ...project.activities.map((a): TimelineEvent => ({
      id: a.id,
      kind: "note",
      date: a.createdAt.toISOString(),
      title: a.contenu.slice(0, 80),
      body: a.contenu,
      userName: a.user?.name ?? null,
    })),
  ];
  const nbPhotos = timelineEvents.filter((e) => e.kind === "photo").length;

  const billsCost = bills.reduce((s, b) => s + Number(b.sousTotal), 0);
  const expensesCost = expenses.reduce((s, e) => s + Number(e.montant), 0);

  const permis = ONGLETS.filter((o) => (o === "achats" ? !!demarrage : true));
  const demande = searchParams?.onglet ? ONGLET_DE[searchParams.onglet] ?? searchParams.onglet : null;
  const ongletInitial = demande && permis.includes(demande) ? demande : "resume";
  // Cockpit (lot 6) : projection calculée avec les lectures déjà faites (prévu vs réel, revenu, état, factures).
  const facturesCockpit = invoices.map((f) => ({ numero: f.numero, statut: f.statut, total: Number(f.total), dateEcheance: f.dateEcheance, paye: f.payments.reduce((s, x) => s + Number(x.montant), 0) }));
  const projection = showFinance && revenu
    ? calculerProjection({
        vendu: revenu.vendu, ...postesDeComparaison(prevuReel), engage: engageProjet,
        avancee: etatDuProjet?.avanceeSource === "taches" ? etatDuProjet.avancee : null,
        termine: project.status === "TERMINE",
        facture: revenu.facture, encaisse: factureEncaisse(facturesCockpit.filter((f) => f.statut !== "BROUILLON")),
        seuilEcartPoints: seuilEcart,
      })
    : null;
  // Fusion de projets (rôle de projets.fusionner : ADMIN) : projets non archivés proposés, même client d'abord (fusion-dialogue).
  const peutFusionner = user.role === "ADMIN" || user.role === "SUPERADMIN";
  const candidatsFusion = peutFusionner && !project.archivedAt
    ? await auMieux(db.project.findMany({ where: { archivedAt: null, id: { not: idProjet } }, select: { id: true, name: true, clientId: true, client: { select: { name: true } } }, orderBy: { name: "asc" }, take: 500 })
        .then((ps) => ps.map((p) => ({ id: p.id, name: p.name, clientId: p.clientId, clientNom: p.client?.name ?? null }))), null)
    : null;
  // Fenêtre « voici ce qui disparaît » (L1-07) : comptée seulement pour un projet supprimable (sinon : « Archiver »).
  const [nbTodos, nbActivites, nbSoumissions] = [project.todos.length, project.activities.length, project.quotes.length];
  const apercuSuppression = bureau && etatDuProjet?.supprimable
    ? await auMieux(Promise.all([
        db.scheduleTask.count({ where: { projectId: idProjet } }),
        db.shoppingItem.count({ where: { projectId: idProjet } }),
        db.document.count({ where: { projectId: idProjet, type: { startsWith: "image/" } } }),
        db.document.count({ where: { projectId: idProjet, OR: [{ type: null }, { NOT: { type: { startsWith: "image/" } } }] } }),
      ]).then(([taches, achats, photos, docs]) => ({
        supprimes: [
          { n: taches, libelle: "tâche(s) de l'échéancier" },
          { n: nbTodos, libelle: "tâche(s) à faire" },
          { n: achats, libelle: "article(s) de la liste d'achat" },
          { n: photos, libelle: "photo(s) (fichiers effacés)" },
          { n: docs, libelle: "document(s) (fichiers effacés)" },
          { n: nbActivites, libelle: "note(s) d'activité" },
        ].filter((l) => l.n > 0),
        conserves: nbSoumissions ? [{ n: nbSoumissions, libelle: "soumission(s), détachée(s) du projet" }] : [],
      })), null)
    : null;

  return (
    <div>
      <PageHeader
        title={project.name}
        description={
          <Link href={`/clients/${project.client.id}`} className="hover:underline">
            {project.client.name}
          </Link>
        }
      >
        <Badge variant={projectStatusVariant[project.status]}>
          {projectStatusLabel[project.status]}
        </Badge>
        {project.status !== "TERMINE" && project.status !== "ANNULE" && project.client.phone && <BoutonEnRoute cible={{ projectId: project.id }} />}
        {bureau && <ProjectForm project={projetPourFormulaire(project)} clients={clients} users={users} />}
        {bureau && <NouvelleDemandeService clientId={project.client.id} projectId={project.id} />}
        {bureau && (
          <Button asChild variant="outline" size="sm">
            <Link
              href={`/comptabilite/factures/nouvelle?clientId=${project.client.id}&projectId=${project.id}`}
            >
              Créer une facture
            </Link>
          </Button>
        )}
        {bureau && etatDuProjet && (
          <SupprimerProjet
            projectId={project.id}
            nom={project.name}
            supprimable={etatDuProjet.supprimable}
            raison={etatDuProjet.raisonNonSupprimable}
            archive={!!project.archivedAt}
            supprimes={apercuSuppression?.supprimes ?? []}
            conserves={apercuSuppression?.conserves ?? []}
          />
        )}
        {candidatsFusion && <FusionDialogue projectId={project.id} nom={project.name} clientId={project.clientId} candidats={candidatsFusion} />}
      </PageHeader>

      {etatDuProjet && <EtatDuProjet etat={etatDuProjet} jalons={jalons} />}
      {projection && <CockpitProjet p={projection} prochaine={prochaineEcheance(facturesCockpit)} aujourdhui={jourQuebec(new Date())} />}
      <ARetenir projectId={project.id} points={lireARetenir(project.aRetenir)} peutModifier={gereDemarrage} />
      <CarteConditionsDebut projectId={project.id} peutModifier={gereDemarrage} />

      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <InfoCard icon={<CalendarRange className="h-4 w-4" />} label="Période">
          {project.dateDebut ? formatDate(project.dateDebut) : "—"} →{" "}
          {project.dateFin ? formatDate(project.dateFin) : "—"}
        </InfoCard>
        {showFinance && (
          <InfoCard icon={<DollarSign className="h-4 w-4" />} label="Budget (coût prévu)">
            {project.budget != null ? formatCAD(Number(project.budget)) : "—"}
          </InfoCard>
        )}
        <InfoCard icon={<UserIcon className="h-4 w-4" />} label="Responsable">
          {project.responsable?.name ?? "—"}
          {portailSt && portailSt.attributions.some((a) => a.etat === "active") && (
            <span className="mt-1 block text-xs font-normal text-muted-foreground" data-attitre-sous-traitants>
              Sous-traitant{portailSt.attributions.filter((a) => a.etat === "active").length > 1 ? "s" : ""} :{" "}
              {portailSt.attributions.filter((a) => a.etat === "active").map((a) => a.sousTraitant.nom).join(", ")}
            </span>
          )}
        </InfoCard>
        <InfoCard icon={<MapPin className="h-4 w-4" />} label="Chantier">
          {project.address || project.city ? (
            <LienAdresse adresse={[project.address, project.city].filter(Boolean).join(", ")} />
          ) : "—"}
        </InfoCard>
      </div>

      {project.lead && (
        <p className="mb-4 text-sm text-muted-foreground">
          Issu du lead{" "}
          <Link href={`/leads/${project.lead.id}`} className="font-medium text-foreground hover:underline">
            {project.lead.title}
          </Link>
        </p>
      )}

      <Tabs defaultValue={ongletInitial}>
        <TabsList className="flex-wrap">
          <TabsTrigger value="resume">Résumé{nbPhotos > 0 ? ` (${nbPhotos} photos)` : ""}</TabsTrigger>
          <TabsTrigger value="travaux">Travaux ({project.todos.filter((t) => t.statut !== "FAIT").length} à faire)</TabsTrigger>
          {demarrage && (
            <TabsTrigger value="achats">
              Liste d&apos;achat ({demarrage.plan.achats.filter((a) => a.statut !== "ANNULE").length})
              {demarrage.plan.totauxAchats.enRetard > 0 && <span className="ml-1 rounded-full bg-destructive px-1.5 text-2xs text-destructive-foreground">{demarrage.plan.totauxAchats.enRetard}</span>}
            </TabsTrigger>
          )}
          <TabsTrigger value="argent">Argent</TabsTrigger>
          <TabsTrigger value="dossier">Dossier ({documents.length})</TabsTrigger>
        </TabsList>

        {/* ── Résumé : réglages, clôture, chronologie (photos, notes), activité ── */}
        <TabsContent value="resume">
          <div className="space-y-6">
      {canEdit && (
        <Card className="mb-6">
          <CardContent className="grid gap-4 pt-6 sm:grid-cols-2">
            <ChoixResponsable users={users} actuel={project.responsableId} action={setProjetResponsable.bind(null, project.id)} />
            <ChoixSuivi le={suiviProjet?.echeance ?? null} note={noteSuiviProjet} action={setProjetSuivi.bind(null, project.id)} />
            <ChoixAttente de={project.attenteDe} note={project.attenteNote} depuis={project.attenteDepuis} action={setProjetAttente.bind(null, project.id)} />
            <ChoixPriorite actuelle={project.priorite} action={setProjetPriorite.bind(null, project.id)} />
          </CardContent>
        </Card>
      )}
      {bureau && (
        <div className="mb-6 max-w-lg">
          <ProjectClosing
            projectId={project.id}
            statut={project.status}
            paye={project.paye}
            rappelsPaiement={project.rappelsPaiement}
          />
        </div>
      )}
            <ConceptionSigneeProjet projectId={project.id} peutModifier={bureau} />
            {bureau && <ApresVenteProjet projectId={project.id} peutModifier={bureau} />}
            <AujourdhuiChantier projectId={project.id} />
            <SanteDuProjet projectId={project.id} />
            {canEdit && <ClotureGuidee projectId={project.id} peutTerminer={canEdit} />}
            <SuiviClient projectId={project.id} />
            <VideosClient projectId={project.id} />
            <AvisClient projectId={project.id} aContact={!!(project.client.phone || project.client.email)} />
            <Bloc titre="Chronologie" id="chronologie">
          <div className="space-y-4">
            <ProjectTimeline projectId={project.id} events={timelineEvents} canEditDates={bureau} partageSt={bureau} />
            <Card>
              <CardContent className="pt-6">
                <AddNoteForm action={addProjectActivity.bind(null, project.id)} />
              </CardContent>
            </Card>
          </div>
            </Bloc>
          </div>
        </TabsContent>

        {/* ── Travaux : échéancier, plan de démarrage, tâches, sous-traitants, pointage ── */}
        <TabsContent value="travaux">
          <div className="space-y-6">
            <Bloc titre="Échéancier" id="echeancier">
          <ScheduleBoard
            projectId={project.id}
            tasks={schedule.boardTasks}
            criticalIds={schedule.criticalIds}
            resources={resources.map((r) => ({ id: r.id, nom: r.nom, type: r.type }))}
            overloads={schedule.overloads}
            aFaire={project.todos
              .filter((t) => t.echeance)
              .map((t) => ({ id: t.id, titre: t.titre, echeance: jourEcheance(t.echeance!), fait: t.statut === "FAIT", assigne: t.assignedTo?.name ?? null }))}
          />
            </Bloc>
            {demarrage && (
            <Bloc titre="Démarrage du projet" id="demarrage">
            <div className="space-y-6">
              <OngletDemarrage projectId={project.id} plan={demarrage.plan} peutModifier={gereDemarrage} showFinance={showFinance} aujourdhui={demarrage.aujourdhui} />
              <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                <Card>
                  <CardHeader>
                    <CardTitle className="text-base">Déroulement <span className="text-xs font-normal text-muted-foreground">(vue du client)</span></CardTitle>
                  </CardHeader>
                  <CardContent>
                    <Deroulement etapes={demarrage.deroulement} />
                  </CardContent>
                </Card>
                <Equipement projectId={project.id} equipements={demarrage.plan.equipements} fournisseurs={demarrage.fournisseurs} types={demarrage.types} showFinance={showFinance} peutModifier={gereDemarrage} />
              </div>
            </div>
            </Bloc>
            )}
            {/* Lot 8 (L8-02) : ce que le client doit encore choisir, pour quand (Gantt) et avec quel budget (finances). */}
            <Bloc titre="Sélections du client" id="selections">
              <SelectionsProjet projectId={project.id} />
            </Bloc>
            {fichesIncluses && (
              <Bloc titre="Plans (2D et 3D)" id="plans">
                <PlansProjet projectId={project.id} peutModifier={bureau} />
              </Bloc>
            )}
            <Bloc titre="Retouches avant la remise" id="deficiences">
              <DeficiencesProjet projectId={project.id} />
            </Bloc>
            <Bloc titre="Tâches" id="taches" compte={project.todos.length}>
          <Card>
            <CardContent className="space-y-4 pt-6">
              <TodoQuickAdd
                context={{ projectId: project.id }}
                users={canEdit ? users : undefined}
                moiId={user.id}
              />
              <TodoList
                todos={project.todos.map(toTodoItem)}
                showContext={false}
                users={canEdit ? users : undefined}
                moiId={user.id}
              />
            </CardContent>
          </Card>
            </Bloc>
            {canEdit && (
              <Bloc titre="Équipe et programme" id="programme">
                <ProgrammeChantier projectId={project.id} demain={plusJours(jourQuebec(new Date()), 1)} canalId={project.chatCanalId} />
              </Bloc>
            )}
            {portailSt && (
              <Bloc titre="Sous-traitants" id="sous-traitants">
          <SousTraitantsCarte projectId={project.id} d={portailSt} gestion={user.role === "SUPERADMIN" || user.role === "ADMIN"} nomEntreprise={identite ? (identite.marque.operatrice ? "Exemple" : identite.nom) : ""} />
              </Bloc>
            )}
            {canEdit && (
            <Bloc titre="Pointage" id="pointage">
            <div className="space-y-6">
              {bureau && (
              <Card>
                <CardHeader>
                  <CardTitle>Géorepérage du chantier</CardTitle>
                </CardHeader>
                <CardContent>
                  <GeofenceSetup
                    projectId={project.id}
                    lat={project.lat}
                    lng={project.lng}
                    rayonM={project.geofenceRayonM}
                  />
                </CardContent>
              </Card>
              )}
              {lignesProductivite.length > 0 && (
                <Card>
                  <CardHeader>
                    <CardTitle>Productivité par tâche (estimation)</CardTitle>
                  </CardHeader>
                  <CardContent>
                    {heuresSansTache > 0 && <p className="mb-2 text-xs text-warning">{heuresSansTache.toFixed(2)} h pointées sans tâche : elles ne comptent pas dans la calibration (l&apos;équipe doit choisir la tâche en pointant).</p>}
                    <ProductiviteTaches lignes={lignesProductivite} facteurs={facteursEstim.map((f) => ({ code: f.code, nom: f.nom, choix: ((f.choix as { valeur: string; multiplicateur: number }[]) ?? []).filter((c) => c.multiplicateur !== 1).map((c) => c.valeur) }))} />
                  </CardContent>
                </Card>
              )}
              <Card>
                <CardHeader>
                  <CardTitle>{showFinance ? "Coût de main-d’œuvre" : "Heures pointées"}</CardTitle>
                  {showFinance && (
                    <p className="text-xs text-muted-foreground">{LIBELLE_MO_EMPLOYES}</p>
                  )}
                </CardHeader>
                <CardContent>
                  {laborRows.length === 0 ? (
                    <p className="py-4 text-center text-sm text-muted-foreground">
                      Aucune heure pointée sur ce chantier.
                    </p>
                  ) : (
                    <>
                      <ul className="divide-y">
                        {laborRows.map((v) => (
                          <li key={v.id} className="flex items-center justify-between py-2 text-sm">
                            <Link href={`/equipe/employes/${v.id}`} className="font-medium hover:underline">
                              {v.nom}
                            </Link>
                            <span className="tabular-nums">
                              {v.heures.toFixed(2)} h{showFinance ? ` · ${formatCAD(v.cost)}` : ""}
                            </span>
                          </li>
                        ))}
                      </ul>
                      <div className="mt-3 flex items-center justify-between border-t pt-3 font-semibold">
                        <span>Total ({laborHeures.toFixed(2)} h)</span>
                        {showFinance && <span>{formatCAD(laborCost)}</span>}
                      </div>
                    </>
                  )}
                </CardContent>
              </Card>
            </div>
            </Bloc>
            )}
            <CarteBillets projectId={project.id} peutModifier={gereDemarrage} finance={showFinance} />
          </div>
        </TabsContent>

        {demarrage && (
          <TabsContent value="achats">
            <ListeAchat
              projectId={project.id}
              achats={demarrage.plan.achats}
              fournisseurs={demarrage.fournisseurs}
              materiaux={demarrage.materiaux}
              factures={showFinance ? bills.map((b) => ({ id: b.id, libelle: `${b.numero} — ${b.vendor.nom} (${formatCAD(Number(b.sousTotal))})` })) : []}
              depenses={showFinance ? expenses.map((e) => ({ id: e.id, libelle: `${e.numero}${e.vendor?.nom ? ` — ${e.vendor.nom}` : ""} (${formatCAD(Number(e.montant))})` })) : []}
              totalEstime={demarrage.plan.totauxAchats.estime}
              totalReel={demarrage.totalReel}
              showFinance={showFinance}
              peutModifier={gereDemarrage}
            />
            <div className="mt-6">
              <Bloc titre="Bons de commande" id="bons" compte={bonsProjet.filter((b) => b.statut !== "ANNULE").length}>
                <BonsCommande
                  projectId={project.id}
                  bons={bonsProjet}
                  fournisseurs={demarrage.fournisseurs}
                  factures={showFinance ? bills.map((b) => ({ id: b.id, libelle: `${b.numero} — ${b.vendor.nom} (${formatCAD(Number(b.sousTotal))})` })) : []}
                  showFinance={showFinance}
                  peutGerer={gereDemarrage}
                  peutEmettre={user.role === "ADMIN" || user.role === "SUPERADMIN"}
                />
              </Bloc>
            </div>
          </TabsContent>
        )}

        {/* ── Argent : prévu d'abord, réel ensuite, puis devis et factures ── */}
        <TabsContent value="argent">
          <div className="space-y-6">
            {showFinance && (
              <Bloc titre="Payé par le client" id="paye">
                <PayeParClient projectId={project.id} />
              </Bloc>
            )}
            {showFinance && <Versements projectId={project.id} />}
            <AvenantsProjet projectId={project.id} />
            {showFinance && <BilanProjet projectId={project.id} />}
            {suivi && (
              <Bloc titre="Suivi du coût au fil des jours" id="suivi">
                <Card>
                  <CardContent className="pt-6">
                    <p className="mb-3 text-xs text-muted-foreground">{LIBELLE_MO_FORFAIT}</p>
                    <SuiviDesCouts s={suivi} />
                  </CardContent>
                </Card>
              </Bloc>
            )}
      {showFinance && prevuReel && (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2">
              <Scale className="h-4 w-4" /> Prévu vs réel
              <span className="text-xs font-normal text-muted-foreground">(sans TPS / TVQ)</span>
              <Link href="/devis/prevu-reel" className="ml-auto text-xs font-normal text-primary hover:underline">Tous les chantiers →</Link>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="mb-3 text-xs text-muted-foreground">{LIBELLE_MO_FORFAIT}</p>
            <TableauPrevuReel c={prevuReel} action={budgetInterne ? <ModifierPrevu budget={budgetInterne} /> : undefined} />
          </CardContent>
        </Card>
      )}
      {showFinance && (
        <Card className="mb-6">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <DollarSign className="h-4 w-4" /> Coûts réels du projet
              <span className="text-xs font-normal text-muted-foreground">(sans TPS / TVQ)</span>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <p className="mb-3 text-xs text-muted-foreground">Main-d&apos;œuvre : {LIBELLE_MO_EMPLOYES}</p>
            <ProjectCosts
              revenueHT={revenu?.montant ?? 0}
              sourceRevenu={revenu?.libelle ?? "aucune soumission acceptée"}
              invoices={invoices.map((f) => ({
                id: f.id,
                href: `/comptabilite/factures/${f.id}`,
                titre: f.numero,
                date: formatDate(f.date),
                montant: Number(f.total),
                badge: invoiceStatutLabel[f.statut],
              }))}
              laborRows={laborRows.map((v) => ({
                id: v.id,
                href: `/equipe/employes/${v.id}`,
                titre: v.nom,
                sousTitre: `${v.heures.toFixed(2)} h`,
                montant: v.cost,
              }))}
              laborCost={laborCost}
              laborHeures={laborHeures}
              bills={bills.map((b) => ({
                id: b.id,
                href: `/comptabilite/fournisseurs/${b.id}`,
                titre: b.numero,
                sousTitre: b.vendor.nom,
                date: formatDate(b.date),
                montant: Number(b.sousTotal),
                badge: billStatutLabel[b.statut],
              }))}
              billsCost={billsCost}
              expenses={expenses.map((e) => ({
                id: e.id,
                href: `/comptabilite/depenses/${e.id}`,
                titre: e.numero,
                sousTitre: e.vendor?.nom ?? undefined,
                date: formatDate(e.date),
                montant: Number(e.montant),
              }))}
              expensesCost={expensesCost}
            />
          </CardContent>
        </Card>
      )}
            <Bloc titre="Devis" id="devis" compte={project.quotes.length}>
          <Card>
            <CardContent className="p-0">
              {bureau && (
                <div className="flex flex-wrap justify-end gap-2 p-4">
                  <ProjectQuoteUpload projectId={project.id} />
                  <Link href={`/devis/nouveau?projectId=${project.id}&clientId=${project.client.id}`}>
                    <Button size="sm">Nouveau devis</Button>
                  </Link>
                </div>
              )}
              {project.quotes.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">Aucun devis.</p>
              ) : (
                <ul className="divide-y">
                  {project.quotes.map((q) => (
                    <li key={q.id} className="flex items-center">
                      <Link
                        href={`/devis/${q.id}`}
                        className="flex flex-1 items-center justify-between p-4 hover:bg-muted/50"
                      >
                        <span className="font-medium">{libelleDevis(q.numero, q.titre)}</span>
                        <span className="flex items-center gap-3">
                          {showFinance && <span className="text-sm">{formatCAD(Number(q.total))}</span>}
                          <Badge variant={quoteStatusVariant[q.status]}>
                            {quoteStatusLabel[q.status]}
                          </Badge>
                        </span>
                      </Link>
                      {bureau && (
                        <span className="pr-3">
                          <QuotePdfReplaceButton quoteId={q.id} />
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
            </Bloc>
            {showFinance && (
            <Bloc titre="Factures" id="factures" compte={invoices.length}>
            <Card>
              <CardContent className="p-0">
                {bureau && (
                  <div className="flex justify-end p-4">
                    <Link href={`/comptabilite/factures/nouvelle?clientId=${project.client.id}&projectId=${project.id}`}>
                      <Button size="sm">Créer une facture</Button>
                    </Link>
                  </div>
                )}
                {invoices.length === 0 ? (
                  <p className="py-8 text-center text-sm text-muted-foreground">
                    Aucune facture. Créez-en une — une fois « Envoyée &amp; comptabilisée », elle apparaît dans la comptabilité et les revenus.
                  </p>
                ) : (
                  <ul className="divide-y">
                    {invoices.map((f) => (
                      <li key={f.id} className="flex items-center">
                        <Link
                          href={`/comptabilite/factures/${f.id}`}
                          className="flex flex-1 items-center justify-between gap-3 p-4 hover:bg-muted/50"
                        >
                          <span className="min-w-0">
                            <span className="font-medium">{f.numero}</span>
                            <span className="block text-xs text-muted-foreground">{formatDate(f.date)}</span>
                          </span>
                          <span className="flex shrink-0 items-center gap-3">
                            <span className="text-sm tabular-nums">{formatCAD(Number(f.total))}</span>
                            <Badge variant={invoiceStatutVariant[f.statut]}>{invoiceStatutLabel[f.statut]}</Badge>
                          </span>
                        </Link>
                        <a
                          href={`/api/export/facture/${f.id}`}
                          target="_blank"
                          rel="noreferrer"
                          title="Télécharger le PDF"
                          className="px-3 text-muted-foreground hover:text-foreground"
                        >
                          <FileDown className="h-4 w-4" />
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
                {invoices.some((f) => f.statut === "BROUILLON") && (
                  <p className="border-t px-4 py-2 text-xs text-muted-foreground">
                    ⚠️ Une facture en <strong>brouillon</strong> n&apos;affecte pas encore la comptabilité ni les revenus.
                    Ouvrez-la puis cliquez « Envoyer &amp; comptabiliser ».
                  </p>
                )}
              </CardContent>
            </Card>
            </Bloc>
            )}
          </div>
        </TabsContent>

        {/* ── Dossier : documents, fiches de mesures, historique des modifications ── */}
        <TabsContent value="dossier">
          <div className="space-y-6">
            <Bloc titre="Documents" id="documents" compte={documents.length}>
          <DocumentsPanel
            documents={documents.map((d) => ({
              id: d.id,
              nom: d.nom,
              type: d.type,
              createdAt: d.createdAt,
              uploadedByName: d.uploadedBy?.name ?? null,
              partage: d.partage,
              categorie: d.categorie,
            }))}
            target={{ projectId: project.id }}
            partageSt={bureau ? { projectId: project.id } : undefined}
            allowCamera
          />
            </Bloc>
            {fichesIncluses && (
              <Bloc titre="Mesures" id="mesures">
                <FichesCarte projectId={project.id} />
              </Bloc>
            )}
            {bureau && (
              <Bloc titre="Rendus IA" id="rendus">
                <RendusProjet projectId={project.id} />
              </Bloc>
            )}
            <Bloc titre="Conversation du chantier" id="conversation">
              <Card>
                <CardContent className="pt-6">
                  <ConversationChantier projectId={project.id} />
                </CardContent>
              </Card>
            </Bloc>
            <Bloc titre="Historique des modifications" id="historique">
          <Card>
            <CardContent className="pt-6">
              <AuditTrail entityType="PROJECT" entityId={project.id} />
            </CardContent>
          </Card>
            </Bloc>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function InfoCard({
  icon,
  label,
  children,
}: {
  icon: React.ReactNode;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <CardContent className="pt-6">
        <div className="mb-1 flex items-center gap-2 text-xs text-muted-foreground">
          {icon}
          {label}
        </div>
        <p className="text-sm font-medium">{children}</p>
      </CardContent>
    </Card>
  );
}

/**
 * Module 16 — données des onglets Démarrage et Liste d'achat (lectures de lib/projects/lecture.ts). Listes de choix
 * (fournisseurs, matériaux, types d'équipement) seulement pour les rôles qui modifient ; total réel pour les finances.
 */
async function chargerDemarrage(projectId: string, o: { gere: boolean; finance: boolean }) {
  const { db } = await prismaOrg();
  const [plan, deroulement, totalReel, fournisseurs, materiaux, types] = await Promise.all([
    lirePlanProjet(projectId),
    deroulementProjet(projectId),
    o.finance ? totalReelAchats(projectId) : Promise.resolve(null),
    o.gere ? db.vendor.findMany({ where: { actif: true }, select: { id: true, nom: true }, orderBy: { nom: "asc" }, take: 2000 }) : Promise.resolve([]),
    o.gere ? db.material.findMany({ where: { actif: true }, select: { id: true, nom: true, unite: true }, orderBy: { nom: "asc" }, take: 3000 }) : Promise.resolve([]),
    o.gere ? db.equipmentType.findMany({ where: { actif: true }, select: { id: true, nom: true }, orderBy: { nom: "asc" }, take: 500 }) : Promise.resolve([]),
  ]);
  if (!plan) return null;
  return {
    plan,
    deroulement,
    totalReel,
    fournisseurs: fournisseurs.map((v) => ({ id: v.id, libelle: v.nom })),
    materiaux: materiaux.map((m) => ({ id: m.id, libelle: m.nom, unite: m.unite })),
    types: types.map((t) => ({ id: t.id, libelle: t.nom })),
    aujourdhui: jourQuebec(new Date()),
  };
}

/** Section titrée d'un onglet regroupé (ancre `#<id>` pour les liens directs). */
function Bloc({ titre, id, compte, children }: { titre: string; id: string; compte?: number; children: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20">
      <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
        {titre}
        {compte != null && compte > 0 ? <span className="ml-1.5 font-normal normal-case">({compte})</span> : null}
      </h2>
      {children}
    </section>
  );
}
