import { sansRenvoisImages } from "@/lib/conversations/images-courriel";
import { VideosClient } from "@/components/videotheque/videos-client";
import { envoisPlanifies } from "@/lib/conversations/envoi-lead";
import { notFound } from "next/navigation";
import { LienAdresse, LienTel, LienCourriel } from "@/components/liens-contact";
import Link from "next/link";
import { prismaOrg } from "@/lib/organisation/db";
import { requireRole } from "@/lib/session";
import { getClientsForSelect, getUsersForSelect } from "@/lib/queries";
import { Suspense } from "react";
import { Plus, Bot, User, MessageSquare, Mail, MessagesSquare, Camera, Wand2 } from "lucide-react";
import { FilSocialFiche } from "@/components/fil-social/fil-social";
import { etatBotSocial } from "@/lib/chatbot/fil-social";
import {
  leadStageLabel,
  leadSourceLabel,
  contactLienLabel,
  quoteStatusLabel,
  quoteStatusVariant,
} from "@/lib/labels";
import { formatCAD, formatDateTime, cn } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FriseEtapes } from "@/components/leads/frise-etapes";
import { FichesCarte } from "../../fiches/fiches-carte";
import { EtapesDossier } from "@/components/fiche/etapes-dossier";
import { dossiersFiche } from "@/lib/dossiers/barre";
import { PlanchesCarte } from "../../fiches/planches-carte";
import { ConfigurateursCarte } from "@/app/(app)/configurateurs/configurateurs-carte";
import { nombrePlanches } from "@/lib/materiaux/donnees";
import { rendusDuLead } from "@/lib/rendus/lister";
import { marquerFinaux } from "@/lib/rendus/final";
import { PhotosLead } from "@/components/leads/photos-lead";
import { AjouterPhotos } from "@/components/photos-fiche";
import { BoutonEnRoute } from "@/components/en-route";
import { photosParMessage, texteSansMarqueMms, type PhotoLead } from "@/lib/leads/photos-fiche";
import { estimationsDuDossier } from "@/lib/estimate/dossier";
import { EstimationsDossier } from "@/components/fiche/estimations-dossier";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ActivityList } from "@/components/activity-list";
import { AddNoteForm } from "@/components/add-note-form";
import { ConfirmDeleteButton } from "@/components/confirm-delete-button";
import { AuditTrail } from "@/components/audit-trail";
import { LeadForm } from "../lead-form";
import type { Lead } from "@prisma/client";
import { ConvertLeadButton } from "./convert-button";
import { LeadQuickActions } from "./lead-quick-actions";
import { BoutonAppeler } from "@/components/leads/bouton-appeler";
import { BandeauRdvPasse, type LeadAppel } from "@/components/leads/resultat-appel";
import { prenomDe } from "@/lib/leads/modeles-texto";
import { genreRdvDe } from "@/lib/leads/rdv-types";
import { appelsSansReponse } from "@/lib/leads/appels";
import { AttenteLead } from "./attente-lead";
import { ChoixResponsable, ChoixSuivi } from "@/components/reglages-rapides";
import { suiviOuvert } from "@/lib/reglages-rapides";
import { planSuivi, type PlanSuivi } from "@/lib/leads/plan-suivi";
import { DemandeLead } from "./demande-lead";
import { detailsPourAffichage } from "@/lib/leads/details";
import { OngletsConversation } from "./onglets-conversation";
import { resumeVues } from "@/lib/rencontre/video";
import { vuesParSoumission } from "@/lib/soumission-vues";
import { deleteLead, restoreLead, addLeadActivity, setLeadResponsable, setLeadSuivi } from "../actions";
import { fusionnerDevis, MENTION_VIA_FICHE_CLIENT } from "@/lib/devis-liens";
import { libelleDevis } from "@/lib/devis-titre";
import { SANS_REPONSE_AUTO } from "@/lib/sms-entrant";
import { getIdentite } from "@/lib/organisation/parametres";
import { NomAssistant, libelleMessageIa } from "@/lib/organisation/voix";
import { categoriesDe } from "@/lib/leads/categorie";
import { estCategorieManuelle } from "@/lib/leads/categorie-regles";
import { PastilleType } from "@/components/leads/pastille-type";
import { ChoixTypeTravaux } from "@/components/leads/pastille-type-choix";
import { mesurer } from "@/lib/perf/mesure";
import { limiteNotes, lotSuivant } from "./notes";

const STATUT_LABEL: Record<string, string> = {
  NOUVEAU: "Nouveau", CONTACTE_AUTO: "Contacté auto", EN_CONVERSATION: "En conversation",
  QUALIFIE: "Qualifié", RDV_PRIS: "RDV pris", SOUMISSION_ENVOYEE: "Soumission envoyée",
  NON_QUALIFIE: "Non qualifié", HANDOFF: "Reprise humaine", OPT_OUT: "Désinscrit",
};

/** Onglets ouvrables par l'adresse (?onglet=…) : retours du rendu IA, de l'estimation et de la barre d'étapes. */
const ONGLETS_LEAD = ["conversation", "devis", "fiches", "materiaux", "rendus", "activite", "historique"];

/** Le formulaire ne reçoit que les champs du lead (sans messages, devis, employés…) : rien de plus n'est envoyé au
 *  navigateur (L1-05). */
function leadPourFormulaire(
  l: Lead & { client: unknown; assignedTo: unknown; contacts: unknown; quotes: unknown; projects: unknown; activities: unknown; messages: unknown; categorieTravaux: unknown },
): Lead {
  const { client, assignedTo, contacts, quotes, projects, activities, messages, categorieTravaux, ...champs } = l;
  return champs;
}

export default async function LeadDetailPage(props: { params: { id: string }; searchParams: { onglet?: string; notes?: string } }) {
  // L10-01 : chargement journalisé s'il est lent (route = gabarit, jamais l'id).
  return mesurer("page", "/leads/[id]", () => pageLead(props));
}

async function pageLead({ params, searchParams }: { params: { id: string }; searchParams: { onglet?: string; notes?: string } }) {
  await requireRole("ADMIN", "OFFICE");
  const leadId = params.id;
  // L10-07 : notes / activités par lots (« Voir plus » dans l'onglet Activité) ; une de plus pour savoir s'il en reste.
  const limite = limiteNotes(searchParams.notes);
  const { db, orgId } = await prismaOrg();

  // L10-07 : UNE vague pour tout ce qui ne dépend que de l'identifiant du lead (lectures seules ; lead absent → 404
  // juste après, ces lectures reviennent vides).
  const [
    identite, lead, clients, users, categoriesActives,
    rendus, nbFiches, estimations, nbPlanches, vuesVideo,
    docsPhotos, suiviLead, draftTodo, creation, planTrouve, resumeAppels,
  ] = await Promise.all([
    // Exemple : « Jean », « signé Exemple » (inchangé) ; autre organisation : l'assistant IA et sa signature.
    getIdentite(),
    db.lead.findUnique({
      where: { id: leadId },
      include: {
        // Devis du client du lead : affichés aussi dans l'onglet Devis (dossier complet).
        client: { include: { quotes: { orderBy: { createdAt: "desc" } } } },
        // Employés : le nom seulement (jamais l'objet User complet, qui contient l'empreinte du mot de passe — L1-05).
        assignedTo: { select: { id: true, name: true } },
        contacts: { orderBy: { ordre: "asc" } },
        quotes: { orderBy: { createdAt: "desc" } },
        projects: { orderBy: { createdAt: "desc" } },
        activities: {
          orderBy: { createdAt: "desc" },
          take: limite + 1,
          select: { id: true, type: true, contenu: true, createdAt: true, user: { select: { id: true, name: true } } },
        },
        messages: { orderBy: { createdAt: "asc" } },
        categorieTravaux: { select: { id: true, libelle: true, couleur: true, icone: true } },
      },
    }),
    getClientsForSelect(),
    getUsersForSelect(),
    // Type de travaux (plan 18, T1.6) : types actifs (+ celui du lead s'il a été désactivé depuis, plus bas).
    categoriesDe(orgId, { actifsSeulement: true }),
    rendusDuLead(leadId).then((r) => marquerFinaux(r, { leadId })),
    db.fichePiece.count({ where: { leadId } }),
    estimationsDuDossier({ leadId }),
    nombrePlanches({ leadId }),
    resumeVues(leadId),
    // Photos du lead (envoyées par le client par texto / Messenger, ou ajoutées par l'équipe) : carte « Photos » et
    // vignettes dans le fil des textos (2026-11-27).
    db.document.findMany({
      where: { leadId, type: { startsWith: "image/" } },
      orderBy: { createdAt: "asc" },
      select: { id: true, nom: true, createdAt: true, cheminFichier: true, note: true },
    }),
    suiviOuvert({ leadId }),
    db.todo.findFirst({
      where: { leadId, titre: { startsWith: "✍️" }, statut: { not: "FAIT" } },
      orderBy: { createdAt: "desc" },
    }),
    // Qui a ajouté le lead : une entrée CREATE au journal = un membre de l'équipe ;
    // sans entrée = créé automatiquement (site web, pub, courriel, texto entrant…).
    db.auditLog.findFirst({
      where: { entityType: "LEAD", entityId: leadId, action: "CREATE" },
      orderBy: { createdAt: "asc" },
      select: { userName: true },
    }),
    planSuivi(leadId),
    appelsSansReponse([leadId]),
  ]);

  if (!lead) notFound();
  const operatrice = identite.marque.operatrice;
  const libelleIa = libelleMessageIa(operatrice);
  const notesEnPlus = lead.activities.length > limite;
  const notes = notesEnPlus ? lead.activities.slice(0, limite) : lead.activities;
  const typesActifs = categoriesActives.map(({ id, libelle, couleur, icone }) => ({ id, libelle, couleur, icone }));
  const typesChoix = lead.categorieTravaux && !typesActifs.some((t) => t.id === lead.categorieTravaux!.id) ? [...typesActifs, lead.categorieTravaux] : typesActifs;
  const qdSocial = (lead.qualificationData as Record<string, unknown> | null) ?? {};
  const courrielSocial =
    lead.contacts.find((c) => c.isPrimary && c.email)?.email ?? lead.contacts.find((c) => c.email)?.email ?? (typeof qdSocial.courriel === "string" ? qdSocial.courriel : null);
  // Deuxième vague : ce qui dépend du lead lu (devis, projets, téléphone).
  const [vuesDevis, dossiers, bots] = await Promise.all([
    vuesParSoumission(lead.quotes.filter((q) => q.status !== "BROUILLON").map((q) => q.id)),
    // Lead à plusieurs projets : une barre d'étapes par dossier (lib/dossiers/barre.ts) ; null = barre unique.
    lead.projects.length > 1 ? dossiersFiche({ leadId: lead.id }) : Promise.resolve(null),
    // Bots Messenger / Instagram du client (ChatbotX), montrés et coupés avec les suivis automatiques. Au plus 4 s.
    etatBotSocial(lead.phone, courrielSocial),
  ]);
  const projetsDossier = dossiers ? lead.projects.map((p) => ({ id: p.id, nom: p.name })) : undefined;
  const photos: PhotoLead[] = docsPhotos.map((d) => ({ id: d.id, nom: d.nom, date: d.createdAt.toISOString(), note: d.note }));
  const photosDesTextos = photosParMessage(
    lead.messages,
    docsPhotos.map((d, i) => ({ ...photos[i], parTexto: d.cheminFichier.includes("clients-messagerie/") && d.nom.startsWith("Texto ") })),
  );
  // Estimations pas encore devenues un devis (un devis généré est déjà compté dans devisDossier).
  const nbEstimations = estimations.filter((e) => !e.quoteId).length;
  const noteSuiviLead = suiviLead?.description?.startsWith(`${lead.title} — `) ? suiviLead.description.slice(lead.title.length + 3) : null;

  const planDeSuivi: PlanSuivi = planTrouve ?? { prochain: null, faits: [], prevus: [], taches: [], rdv: null, rdvTexte: null };
  const botActif = !lead.optOut && !SANS_REPONSE_AUTO.includes(lead.engagementStatus);
  const textos = lead.messages.filter((m) => m.channel !== "EMAIL");
  const botsSociaux = bots.map((b) => ({ canal: b.canal, botActif: b.botActif }));
  const appels = resumeAppels.get(lead.id) ?? null;
  // L4-02 / L4-04 : ce que la fenêtre « Résultat de l'appel » doit savoir (null = aucun numéro : pas de bouton Appeler).
  const contactPrincipal = lead.contacts.find((c) => c.isPrimary) ?? lead.contacts[0];
  const dernierTexto = [...lead.messages].reverse().find((m) => m.direction === "OUTBOUND" && m.channel !== "EMAIL");
  const infoAppel: LeadAppel = {
    id: lead.id,
    nom: lead.title,
    telephone: lead.phone ?? "",
    etape: lead.stage,
    appelsSansReponse: appels?.n ?? 0,
    prenom: prenomDe(contactPrincipal?.nom),
    typeTravaux: lead.categorieTravaux?.libelle ?? null,
    signature: identite.signature,
    optOut: lead.optOut,
    dernierTextoSortant: dernierTexto ? dernierTexto.createdAt.toISOString() : null,
    hasEmail: lead.contacts.some((c) => !!c.email),
    defaultEndroit: [lead.address, lead.city].filter(Boolean).join(", "),
  };
  const appel: LeadAppel | null = lead.phone ? infoAppel : null;
  // L4-03 : RDV passé et lead encore à « RDV booké » → bandeau Fait / Client absent / Reporter.
  const rdvPasse = lead.stage === "RDV_BOOKE" && lead.rdvAt && lead.rdvAt.getTime() <= Date.now() ? lead.rdvAt : null;
  const courriels = lead.messages.filter((m) => m.channel === "EMAIL");

  const needsConvert = lead.projects.length === 0;
  // Dossier complet : devis du lead + devis de son client, sans doublon.
  const devisDossier = fusionnerDevis(lead.quotes, lead.client?.quotes ?? []);
  const qd = (lead.qualificationData as Record<string, unknown> | null) ?? {};
  const score = lead.qualificationScore;

  return (
    <div>
      <PageHeader
        title={lead.title}
        description={
          <>
            {leadStageLabel[lead.stage]}
            {lead.phone && <> · <LienTel tel={lead.phone} /></>}
            {lead.categorieTravaux && <> · <PastilleType categorie={lead.categorieTravaux} className="align-middle" /></>}
          </>
        }
      >
        {appel && <BoutonAppeler lead={appel} ecoute />}
        {lead.phone && !lead.optOut && (lead.stage === "RDV_BOOKE" || lead.rdvAt) && <BoutonEnRoute cible={{ leadId: lead.id }} />}
        {/* Lead perdu : on ne propose pas de le convertir en projet (changer d'étape d'abord). */}
        {needsConvert && lead.stage !== "PERDU" && <ConvertLeadButton leadId={lead.id} />}
        <LeadForm
          lead={leadPourFormulaire(lead)}
          clients={clients}
          users={users}
          contacts={lead.contacts.map((c) => ({
            nom: c.nom, lien: c.lien, email: c.email ?? "", telephone: c.telephone ?? "",
          }))}
        />
        <ConfirmDeleteButton action={deleteLead.bind(null, lead.id)} undoAction={restoreLead} redirectTo="/clients?tab=leads" />
      </PageHeader>

      {rdvPasse && <BandeauRdvPasse lead={infoAppel} genre={genreRdvDe(lead.rdvType)} quand={rdvPasse.toISOString()} />}

      {lead.stage === "PERDU" && (
        <div className="mb-4 rounded-md border border-destructive-bord bg-destructive-doux px-4 py-3 text-sm text-destructive">
          <p className="font-medium">
            Lead perdu{lead.perduRaison ? ` — ${lead.perduRaison}` : ""}
            {lead.perduLe && <span className="font-normal text-destructive"> · {formatDateTime(lead.perduLe)}</span>}
          </p>
          <p className="mt-1 whitespace-pre-wrap">{lead.perduNote ?? "Aucune explication (perdu avant l'ajout de la note obligatoire)."}</p>
        </div>
      )}

      {/* La demande, structurée (budget, quand, type de travaux…) ; le texte d'origine reste repliable. */}
      <DemandeLead details={detailsPourAffichage(lead)} description={lead.description} />

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Colonne gauche : infos + actions rapides */}
        <div className="space-y-6 lg:col-span-1">
        <Card className="h-fit">
          <CardHeader><CardTitle>Détails</CardTitle></CardHeader>
          <CardContent className="space-y-2 text-sm">
            {lead.client && (
              <Row label="Client">
                <Link href={`/clients/${lead.client.id}`} className="hover:underline text-primary">
                  {lead.client.name}
                </Link>
              </Row>
            )}
            {lead.projects.length > 0 && (
              <Row label={lead.projects.length > 1 ? "Projets" : "Projet"}>
                {lead.projects.map((p) => (
                  <Link key={p.id} href={`/projets/${p.id}`} className="block hover:underline text-primary">
                    {p.name}
                  </Link>
                ))}
              </Row>
            )}
            {(lead.address || lead.city) && (
              <Row label="Adresse">
                <LienAdresse adresse={[lead.address, lead.city, lead.postalCode].filter(Boolean).join(", ")} />
              </Row>
            )}
            <Row label="Ajouté le">
              <span className="block">{formatDateTime(lead.createdAt)}</span>
              <span className="block text-xs font-normal text-muted-foreground">
                {creation ? `par ${creation.userName}` : "automatiquement (bot)"}
              </span>
            </Row>
            {lead.source && <Row label="Source">{typeof qd.source_detail === "string" ? qd.source_detail : leadSourceLabel[lead.source]}</Row>}
            {qd.hors_zone === true && (
              <Row label="Zone">
                <span className="rounded bg-warning-doux px-1.5 py-0.5 text-xs font-medium text-warning">Hors zone</span>
              </Row>
            )}
            {typeof qd.echeancier === "string" && qd.origine === "guide-site" && <Row label="Projet prévu">{qd.echeancier}</Row>}
            {lead.valeurEstimee != null && (
              <Row label="Valeur estimée">{formatCAD(Number(lead.valeurEstimee))}</Row>
            )}
            {lead.assignedTo && <Row label="Assigné à">{lead.assignedTo.name}</Row>}
            {/* Plan 21 : vidéo « Préparer notre première rencontre » envoyée dans le rappel de 24 h. */}
            {vuesVideo.nombre > 0 && (
              <Row label="Vidéo de préparation">
                <span className="block">🎬 Regardée {vuesVideo.nombre} fois{vuesVideo.meilleure > 0 ? ` · jusqu'à ${vuesVideo.meilleure} %` : ""}</span>
                {vuesVideo.derniere && (
                  <span className="block text-xs font-normal text-muted-foreground">
                    dernière fois {formatDateTime(vuesVideo.derniere)}{vuesVideo.vues[0]?.appareil ? ` (${vuesVideo.vues[0].appareil})` : ""}
                  </span>
                )}
              </Row>
            )}
            {vuesVideo.nombre === 0 && lead.messages.some((m) => m.direction === "OUTBOUND" && (m.body.includes("/rencontre/") || m.body.includes("vidéo de préparation"))) && (
              <Row label="Vidéo de préparation">
                <span className="text-muted-foreground">Envoyée, pas encore regardée</span>
              </Row>
            )}
            {lead.quotes
              .filter((q) => q.status !== "BROUILLON")
              .slice(0, 3)
              .map((q) => {
                const v = vuesDevis.get(q.id);
                return (
                  <Row key={q.id} label={`Soumission ${q.numero}`}>
                    {v ? (
                      <>
                        <span className="block">👁 Ouverte {v.nombre} fois</span>
                        <span className="block text-xs font-normal text-muted-foreground">
                          dernière fois {formatDateTime(v.derniere)}{v.appareil ? ` (${v.appareil})` : ""}
                        </span>
                      </>
                    ) : (
                      <span className="text-muted-foreground">Pas encore ouverte</span>
                    )}
                  </Row>
                );
              })}
            {score != null && (
              <Row label="Score IA">
                <span className={score >= 70 ? "text-success" : score >= 40 ? "text-warning" : "text-muted-foreground"}>
                  {score}/100
                </span>
              </Row>
            )}
            {lead.engagementStatus && lead.engagementStatus !== "NOUVEAU" && (
              <Row label={NomAssistant(operatrice)}>
                <Badge variant="outline" className="text-xs">{STATUT_LABEL[lead.engagementStatus] ?? lead.engagementStatus}</Badge>
              </Row>
            )}
            {lead.contacts.length > 0 && (
              <div className="border-t pt-2">
                <p className="mb-1 text-xs font-medium text-muted-foreground">Contacts</p>
                {lead.contacts.map((c) => (
                  <div key={c.id} className="text-sm">
                    <span className="font-medium">{c.nom}</span>
                    <span className="text-muted-foreground"> · {contactLienLabel[c.lien]}</span>
                    {c.telephone && <> · <LienTel tel={c.telephone} /></>}
                    {c.email && <> · <LienCourriel courriel={c.email} /></>}
                  </div>
                ))}
              </div>
            )}
            <div className="space-y-4 border-t pt-4">
              <ChoixTypeTravaux leadId={lead.id} types={typesChoix} actuel={lead.categorieTravauxId} manuel={estCategorieManuelle(lead.details)} />
              <ChoixResponsable users={users} actuel={lead.assignedToId} action={setLeadResponsable.bind(null, lead.id)} />
              <AttenteLead leadId={lead.id} de={lead.attenteDe} note={lead.attenteNote} depuis={lead.attenteDepuis} />
              <ChoixSuivi le={suiviLead?.echeance ?? null} note={noteSuiviLead} action={setLeadSuivi.bind(null, lead.id)} />
            </div>
            <LeadQuickActions
              leadId={lead.id}
              appels={appels}
              appel={appel}
              currentStage={lead.stage}
              currentRdvAt={lead.rdvAt}
              currentRdvType={lead.rdvType}
              hasEmail={lead.contacts.some((c) => !!c.email)}
              defaultEndroit={[lead.address, lead.city].filter(Boolean).join(", ")}
              plan={planDeSuivi}
              botActif={botActif}
              botsSociaux={botsSociaux}
              operatrice={operatrice}
              signature={identite.signature}
            />
          </CardContent>
        </Card>
        <FriseEtapes leadId={lead.id} />
        {/* Toujours là : on y ajoute les photos du chantier dès la première visite, avant la soumission et sans projet. */}
        <Card className="h-fit">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Camera className="h-4 w-4" /> Photos
              {photos.length > 0 && <span className="rounded-full bg-primary/15 px-1.5 text-xs font-normal">{photos.length}</span>}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <AjouterPhotos cible={{ leadId: lead.id }} />
            {photos.length > 0 ? <PhotosLead photos={photos} /> : <p className="text-sm text-muted-foreground">Aucune photo pour l'instant. Ajoute celles du chantier tel qu'il est avant les travaux.</p>}
          </CardContent>
        </Card>
        </div>

        {/* Colonne droite : onglets */}
        {/* Sur téléphone : la conversation et les étapes du dossier AVANT les détails (répondre au client d'abord). */}
        <div className="order-first lg:order-none lg:col-span-2">
          <EtapesDossier
            base={`/leads/${lead.id}`}
            nombres={{ mesures: nbFiches, materiaux: nbPlanches, rendus: rendus.length, soumissions: devisDossier.length + nbEstimations }}
            creer={{ mesures: `/leads/${lead.id}?onglet=fiches`, materiaux: `/leads/${lead.id}?onglet=materiaux`, rendu: `/leads/${lead.id}/rendu`, soumission: `/estimations/nouvelle?leadId=${lead.id}` }}
            dossiers={dossiers}
          />
          <Tabs
            key={searchParams.onglet ?? ""}
            defaultValue={searchParams.onglet && ONGLETS_LEAD.includes(searchParams.onglet) ? searchParams.onglet : lead.messages.length > 0 ? "conversation" : "devis"}
          >
            <TabsList className="w-full">
              <TabsTrigger value="conversation" className="flex-1">
                Conversation {lead.messages.length > 0 && <span className="ml-1 rounded-full bg-primary/15 px-1.5 text-xs">{lead.messages.length}</span>}
              </TabsTrigger>
              <TabsTrigger value="devis" className="flex-1">
                Soumissions {devisDossier.length > 0 && <span className="ml-1 rounded-full bg-primary/15 px-1.5 text-xs">{devisDossier.length}</span>}
              </TabsTrigger>
              <TabsTrigger value="fiches" className="flex-1">Mesures</TabsTrigger>
              <TabsTrigger value="materiaux" className="flex-1">Matériaux</TabsTrigger>
              <TabsTrigger value="rendus" className="flex-1">
                Rendus {rendus.length > 0 && <span className="ml-1 rounded-full bg-primary/15 px-1.5 text-xs">{rendus.length}</span>}
              </TabsTrigger>
              <TabsTrigger value="activite" className="flex-1">Activité</TabsTrigger>
              <TabsTrigger value="historique" className="flex-1">Historique</TabsTrigger>
            </TabsList>

            {/* ── Conversation SMS ── */}
            <TabsContent value="conversation">
              <Card>
                <CardContent className="space-y-3 pt-4">
                  <OngletsConversation
                    ongletInitial={textos.length > 0 || courriels.length === 0 ? "textos" : "courriels"}
                    leadId={lead.id}
                    initialDraft={draftTodo?.description ?? ""}
                    hasPhone={!!lead.phone}
                    hasEmail={!!lead.contacts.find((c) => c.isPrimary && c.email)}
                    leadEmail={lead.contacts.find((c) => c.isPrimary)?.email ?? undefined}
                    planifies={await envoisPlanifies(lead.id)}
                  >
                    <TabsList>
                      <TabsTrigger value="textos" className="gap-1.5">
                        <MessageSquare className="h-3.5 w-3.5" /> Textos
                        {textos.length > 0 && <span className="rounded-full bg-primary/15 px-1.5 text-xs">{textos.length}</span>}
                      </TabsTrigger>
                      <TabsTrigger value="courriels" className="gap-1.5">
                        <Mail className="h-3.5 w-3.5" /> Courriels
                        {courriels.length > 0 && <span className="rounded-full bg-primary/15 px-1.5 text-xs">{courriels.length}</span>}
                      </TabsTrigger>
                      <TabsTrigger value="messenger" className="gap-1.5">
                        <MessagesSquare className="h-3.5 w-3.5" /> Messenger
                      </TabsTrigger>
                      <TabsTrigger value="instagram" className="gap-1.5">
                        <Camera className="h-3.5 w-3.5" /> Instagram
                      </TabsTrigger>
                    </TabsList>
                    <TabsContent value="textos" className="space-y-3">
                      {textos.length === 0 ? (
                        <p className="py-6 text-center text-sm text-muted-foreground">
                          Aucun texto pour l'instant.
                          {!lead.phone && " (Aucun numéro de téléphone sur ce lead)"}
                        </p>
                      ) : (
                        textos.map((m) => <Bulle key={m.id} m={m} libelleIa={libelleIa} photos={photos} montrer={photosDesTextos.get(m.id)?.map((x) => x.id)} />)
                      )}
                    </TabsContent>
                    <TabsContent value="courriels" className="space-y-3">
                      {courriels.length === 0 ? (
                        <p className="py-6 text-center text-sm text-muted-foreground">Aucun courriel pour l'instant.</p>
                      ) : (
                        courriels.map((m) => <Bulle key={m.id} m={m} libelleIa={libelleIa} />)
                      )}
                    </TabsContent>
                    {(["Messenger", "Instagram"] as const).map((canal) => (
                      <TabsContent key={canal} value={canal.toLowerCase()} className="space-y-3">
                        <Suspense fallback={<p className="py-6 text-center text-sm text-muted-foreground">Chargement de {canal}…</p>}>
                          <FilSocialFiche phone={lead.phone} email={courrielSocial} chemin={`/leads/${lead.id}`} canal={canal} />
                        </Suspense>
                      </TabsContent>
                    ))}
                  </OngletsConversation>
                </CardContent>
              </Card>
            </TabsContent>

            {/* ── Devis ── */}
            <TabsContent value="devis">
              <Card>
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
                  <CardTitle className="text-base">Soumissions</CardTitle>
                  <span className="flex flex-wrap items-center gap-2">
                    <Link href={`/leads/${lead.id}/rendu`}>
                      <Button size="sm" variant="outline"><Wand2 className="h-4 w-4" /> Rendu IA</Button>
                    </Link>
                    <Link href={`/estimations/nouvelle?leadId=${lead.id}`}>
                      <Button size="sm" variant="outline"><Bot className="h-4 w-4" /> Soumission (estimateur)</Button>
                    </Link>
                    <Link href={`/devis/nouveau?leadId=${lead.id}`}>
                      <Button size="sm"><Plus className="h-4 w-4" /> Nouvelle soumission</Button>
                    </Link>
                  </span>
                </CardHeader>
                <CardContent className="p-0">
                  {estimations.some((e) => !e.quoteId) && <EstimationsDossier estimations={estimations.filter((e) => !e.quoteId)} />}
                  {devisDossier.length === 0 ? (
                    <p className="py-8 text-center text-sm text-muted-foreground">
                      Aucune soumission. Créez-en une avant la conversion en client.
                    </p>
                  ) : (
                    <ul className="divide-y">
                      {devisDossier.map((q) => (
                        <li key={q.id}>
                          <Link href={`/devis/${q.id}`} className="flex items-center justify-between p-4 hover:bg-muted/50">
                            <span>
                              <span className="font-medium">{libelleDevis(q.numero, q.titre)}</span>
                              {q.leadId !== lead.id && (
                                <span className="ml-2 text-xs text-muted-foreground">{MENTION_VIA_FICHE_CLIENT}</span>
                              )}
                            </span>
                            <span className="flex items-center gap-3">
                              <span className="text-sm">{formatCAD(Number(q.total))}</span>
                              <Badge variant={quoteStatusVariant[q.status]}>{quoteStatusLabel[q.status]}</Badge>
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            {/* ── Fiches de mesures ── */}
            <TabsContent value="fiches">
              <FichesCarte leadId={lead.id} projets={projetsDossier} />
              <VideosClient leadId={lead.id} />
            </TabsContent>

            {/* ── Choix des matériaux ── */}
            <TabsContent value="materiaux">
              <PlanchesCarte leadId={lead.id} projets={projetsDossier} />
              <ConfigurateursCarte leadId={lead.id} />
            </TabsContent>

            {/* ── Rendus IA ── */}
            <TabsContent value="rendus">
              <Card>
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
                  <CardTitle className="text-base">Rendus IA</CardTitle>
                  <Link href={`/leads/${lead.id}/rendu`}>
                    <Button size="sm" variant="outline"><Plus className="h-4 w-4" /> Nouveau rendu</Button>
                  </Link>
                </CardHeader>
                <CardContent>
                  {rendus.length === 0 ? (
                    <p className="py-8 text-center text-sm text-muted-foreground">
                      Aucun rendu pour ce lead. « Nouveau rendu » : photo de la pièce, rendu IA, et il s&apos;enregistre ici.
                    </p>
                  ) : (
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                      {rendus.map((d) => (
                        <a
                          key={d.id}
                          href={`/api/files/${d.id}`}
                          target="_blank"
                          rel="noreferrer"
                          className="group block overflow-hidden rounded-lg border"
                          title={d.nom}
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={`/api/files/${d.id}?w=400`}
                            alt={d.nom}
                            className="aspect-square w-full object-cover transition-transform duration-300 group-hover:scale-105"
                          />
                          <p className="truncate border-t px-2 py-1 text-xs text-muted-foreground">{d.final && <span className="text-primary" title="Rendu final d'une soumission ou d'un projet">★ </span>}{d.nom}</p>
                        </a>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            {/* ── Activité ── */}
            <TabsContent value="activite">
              <Card>
                <CardContent className="space-y-4 pt-6">
                  <AddNoteForm action={addLeadActivity.bind(null, lead.id)} defaultType="APPEL" />
                  <ActivityList
                    activities={notes.map((a) => ({
                      id: a.id, type: a.type, contenu: a.contenu,
                      createdAt: a.createdAt, userName: a.user?.name,
                    }))}
                  />
                  {notesEnPlus && lotSuivant(limite) !== null && (
                    <p className="text-center text-sm text-muted-foreground">
                      {limite} plus récentes affichées ·{" "}
                      <Link href={`/leads/${lead.id}?onglet=activite&notes=${lotSuivant(limite)}`} scroll={false} replace className="underline hover:text-foreground">
                        Voir plus
                      </Link>
                    </p>
                  )}
                  {notesEnPlus && lotSuivant(limite) === null && (
                    <p className="text-center text-sm text-muted-foreground">{limite} plus récentes affichées.</p>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            {/* ── Historique ── */}
            <TabsContent value="historique">
              <Card>
                <CardContent className="pt-6">
                  <AuditTrail entityType="LEAD" entityId={lead.id} />
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </div>
  );
}

function Bulle({ m, libelleIa, photos, montrer }: {
  m: { direction: string; aiGenerated: boolean; createdAt: Date; body: string };
  libelleIa: string;
  /** Photos du lead, et celles de CE texto (MMS) : affichées à la place de « [pièce jointe MMS — voir Twilio] ». */
  photos?: PhotoLead[];
  montrer?: string[];
}) {
  const inbound = m.direction === "INBOUND";
  const avecPhotos = !!photos && !!montrer && montrer.length > 0;
  // Les relances par courriel sont journalisées avec le préfixe « [Courriel] » : inutile dans l'onglet Courriels.
  const texte = sansRenvoisImages((avecPhotos ? texteSansMarqueMms(m.body) : m.body).replace(/^\[Courriel\]\s*/, ""));
  return (
    <div className={cn("flex", inbound ? "justify-start" : "justify-end")}>
      <div className={cn("max-w-[80%] rounded-2xl px-3 py-2 text-sm", inbound ? "bg-muted" : "bg-primary text-primary-foreground")}>
        <div className="mb-0.5 flex items-center gap-1 text-xs opacity-70">
          {inbound ? <User className="h-3 w-3" /> : <Bot className="h-3 w-3" />}
          {inbound ? "Client" : m.aiGenerated ? libelleIa : "Vous"} · {formatDateTime(m.createdAt)}
        </div>
        {texte && <p className="whitespace-pre-wrap">{texte}</p>}
        {avecPhotos && <PhotosLead photos={photos} montrer={montrer} variante="bulle" />}
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right font-medium">{children}</span>
    </div>
  );
}
