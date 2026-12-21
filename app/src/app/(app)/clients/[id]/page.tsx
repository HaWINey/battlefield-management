import { sansRenvoisImages } from "@/lib/conversations/images-courriel";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { FilSocialFiche, BotsSociauxFiche } from "@/components/fil-social/fil-social";
import { LienAdresse, LienTel, LienCourriel } from "@/components/liens-contact";
import Link from "next/link";
import { Mail, Phone, MapPin, Users, Bot, User, CalendarDays, StickyNote, Plus } from "lucide-react";
import { prismaOrg } from "@/lib/organisation/db";
import { requireRole } from "@/lib/session";
import { getIdentite } from "@/lib/organisation/parametres";
import { libelleMessageIa } from "@/lib/organisation/voix";
import { clientTypeLabel, projectStatusLabel, projectStatusVariant, quoteStatusLabel, quoteStatusVariant, contactLienLabel } from "@/lib/labels";
import { formatCAD, formatDateTime, cn } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { NouvelleDemandeService } from "@/components/service/nouvelle-demande";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FichesCarte } from "../../fiches/fiches-carte";
import { SupprimerClient } from "./supprimer-client";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ActivityList } from "@/components/activity-list";
import { AddNoteForm } from "@/components/add-note-form";
import { ClientForm } from "../client-form";
import { addClientActivity } from "../actions";
import { ProjectForm } from "../../projets/project-form";
import { getClientsForProjectForm, getUsersForSelect } from "@/lib/queries";
import { DocumentsPanel } from "@/components/documents-panel";
import { PhotosLead } from "@/components/leads/photos-lead";
import { AjouterPhotos } from "@/components/photos-fiche";
import type { PhotoLead } from "@/lib/leads/photos-fiche";
import type { Client } from "@prisma/client";
import { AuditTrail } from "@/components/audit-trail";
import { ClientQuickActions } from "./client-quick-actions";
import { NouveauProjetClient } from "./nouveau-projet";
import { leadFerme } from "@/lib/clients/correspondance";
import { leadStageLabel as libelleEtapeLead } from "@/lib/labels";
import { ReglagesClient } from "./reglages-client";
import { mentionViaLead } from "@/lib/devis-liens";
import { libelleDevis } from "@/lib/devis-titre";
import { EtapesDossier } from "@/components/fiche/etapes-dossier";
import { dossiersFiche } from "@/lib/dossiers/barre";
import { PlanchesCarte } from "../../fiches/planches-carte";
import { ConfigurateursCarte } from "@/app/(app)/configurateurs/configurateurs-carte";
import { nombrePlanches } from "@/lib/materiaux/donnees";
import { EstimationsDossier } from "@/components/fiche/estimations-dossier";
import { rendusDuClient } from "@/lib/rendus/lister";
import { marquerFinaux } from "@/lib/rendus/final";
import { estimationsDuDossier } from "@/lib/estimate/dossier";
import { Button } from "@/components/ui/button";

/** Nom d'un fil de conversation : le lead, et son ou ses projets s'il y en a. */
function libelleFil(l: { title: string; projects: { name: string }[] }): string {
  return l.projects.length ? `${l.title} · projet ${l.projects.map((p) => `« ${p.name} »`).join(", ")}` : l.title;
}

/** Le formulaire ne reçoit que les champs du client (sans documents, activités, employés…) : rien de plus n'est envoyé au
 *  navigateur (L1-05). */
function clientPourFormulaire(c: Client & { projects: unknown; documents: unknown; activities: unknown; contacts: unknown; leads: unknown }): Client {
  const { projects, documents, activities, contacts, leads, ...champs } = c;
  return champs;
}

/** Onglets ouvrables par l'adresse (?onglet=…) : retours du rendu IA, de l'estimation et de la barre d'étapes. */
const ONGLETS_CLIENT = ["projets", "devis", "rendus", "photos", "messages", "documents", "fiches", "materiaux", "historique"];
/** Anciens onglets (avant le regroupement des messages) : un lien `?onglet=messenger` ouvre « Messages ». */
const ALIAS_ONGLET: Record<string, string> = { conversation: "messages", messenger: "messages", instagram: "messages" };

export default async function ClientDetailPage({ params, searchParams }: { params: { id: string }; searchParams: { onglet?: string } }) {
  await requireRole("ADMIN", "OFFICE");
  // Exemple : « Jean (IA) » (inchangé) ; autre organisation : « Assistant IA ».
  const libelleIa = libelleMessageIa((await getIdentite()).marque.operatrice);

  const client = await (await prismaOrg()).db.client.findUnique({
    where: { id: params.id },
    include: {
      projects: { orderBy: { createdAt: "desc" } },
      // Employés : le nom seulement (jamais l'objet User complet, qui contient l'empreinte du mot de passe — L1-05).
      documents: { orderBy: { createdAt: "desc" }, include: { uploadedBy: { select: { id: true, name: true } } } },
      activities: { orderBy: { createdAt: "desc" }, include: { user: { select: { id: true, name: true } } } },
      contacts: { orderBy: { ordre: "asc" } },
      // Tous ses leads (un client déjà servi qui revient en a plusieurs) : la conversation les réunit.
      leads: { orderBy: { createdAt: "desc" }, select: { id: true, title: true, phone: true, stage: true, archivedAt: true, projects: { select: { name: true }, orderBy: { createdAt: "asc" } } } },
    },
  });

  const originLead = client?.leads?.[0] ?? null;

  if (!client) notFound();

  // Conversation : textos et courriels de TOUS les leads du client, en ordre chronologique, avec le fil d'origine de chaque
  // message quand il y a plus d'un lead (lot 5a). Les 500 DERNIERS (L2B-09 : on prenait les 500 premiers, les récents
  // disparaissaient), remis dans l'ordre chronologique ; au-delà, renvoi vers la fiche du lead.
  const LIMITE_MESSAGES = 500;
  const messagesClient = client.leads.length
    ? (await (await prismaOrg()).db.leadMessage.findMany({
        where: { leadId: { in: client.leads.map((l) => l.id) } },
        orderBy: { createdAt: "desc" },
        take: LIMITE_MESSAGES,
        select: { id: true, leadId: true, direction: true, aiGenerated: true, body: true, createdAt: true },
      })).reverse()
    : [];
  const messagesTronques = messagesClient.length >= LIMITE_MESSAGES;
  const plusieursFils = new Set(messagesClient.map((m) => m.leadId)).size > 1;
  const filDe = new Map(client.leads.map((l) => [l.id, libelleFil(l)]));

  // Photos du client : les siennes et celles de ses leads (reçues par texto / Messenger ou ajoutées par l'équipe),
  // avant toute soumission et sans projet.
  const docsPhotos = await (await prismaOrg()).db.document.findMany({
    where: { type: { startsWith: "image/" }, OR: [{ clientId: client.id }, { lead: { clientId: client.id } }] },
    orderBy: { createdAt: "asc" },
    select: { id: true, nom: true, createdAt: true, note: true },
  });
  const photos: PhotoLead[] = docsPhotos.map((d) => ({ id: d.id, nom: d.nom, date: d.createdAt.toISOString(), note: d.note }));

  const [clientOptions, userOptions, devisDossier, rendus, estimations, nbFiches, nbPlanches, dossiers] = await Promise.all([
    getClientsForProjectForm(),
    getUsersForSelect(),
    // Dossier complet : devis du client + devis de ses leads (sans doublon : une seule requête).
    (await prismaOrg()).db.quote.findMany({
      where: { OR: [{ clientId: client.id }, { lead: { clientId: client.id } }] },
      orderBy: { createdAt: "desc" },
      include: { lead: { select: { title: true } } },
    }),
    rendusDuClient(client.id).then((r) => marquerFinaux(r, { clientId: client.id })),
    estimationsDuDossier({ clientId: client.id }),
    (await prismaOrg()).db.fichePiece.count({ where: { clientId: client.id } }), // même périmètre que l'onglet Mesures (FichesCarte)
    nombrePlanches({ clientId: client.id }),
    // Plusieurs projets / demandes : une barre d'étapes par dossier (lib/dossiers/barre.ts) ; null = barre unique.
    dossiersFiche({ clientId: client.id }),
  ]);
  const projetsDossier = dossiers ? client.projects.map((p) => ({ id: p.id, nom: p.name })) : undefined;
  const estimationsEnCours = estimations.filter((e) => !e.quoteId);
  const nouvelleSoumission = `/estimations/nouvelle?clientId=${client.id}`;

  return (
    <div>
      <PageHeader title={client.name} description={clientTypeLabel[client.type]}>
        <NouvelleDemandeService clientId={client.id} projets={client.projects.map((p) => ({ id: p.id, name: p.name, clientId: client.id }))} />
        <ProjectForm
          clients={clientOptions}
          users={userOptions}
          defaultClientId={client.id}
          defaultAddress={client.address ?? undefined}
          defaultCity={client.city ?? undefined}
        />
        <ClientForm
          client={clientPourFormulaire(client)}
          contacts={client.contacts.map((c) => ({
            nom: c.nom,
            lien: c.lien,
            email: c.email ?? "",
            telephone: c.telephone ?? "",
          }))}
        />
        <SupprimerClient clientId={client.id} />
      </PageHeader>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle>Coordonnées</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {client.contacts.length > 0 && (
              <div className="space-y-1">
                {client.contacts.map((c) => (
                  <div key={c.id} className="flex items-start gap-2">
                    <Users className="mt-0.5 h-4 w-4 text-muted-foreground" />
                    <span>
                      {c.nom}
                      <span className="text-muted-foreground"> · {contactLienLabel[c.lien]}</span>
                      {c.telephone && <> · <LienTel tel={c.telephone} /></>}
                      {c.email && <> · <LienCourriel courriel={c.email} /></>}
                    </span>
                  </div>
                ))}
              </div>
            )}
            {client.email && (
              <div className="flex items-center gap-2">
                <Mail className="h-4 w-4 text-muted-foreground" />
                <LienCourriel courriel={client.email} />
              </div>
            )}
            {client.phone && (
              <div className="flex items-center gap-2">
                <Phone className="h-4 w-4 text-muted-foreground" />
                <LienTel tel={client.phone} />
              </div>
            )}
            {(client.address || client.city) && (
              <div className="flex items-start gap-2">
                <MapPin className="mt-0.5 h-4 w-4 text-muted-foreground" />
                <LienAdresse adresse={[client.address, client.city, client.postalCode].filter(Boolean).join(", ")}>
                  {client.address}
                  {client.address && client.city ? ", " : ""}
                  {client.city} {client.postalCode}
                </LienAdresse>
              </div>
            )}
            {client.rdvAt && (
              <div className="flex items-center gap-2">
                <CalendarDays className="h-4 w-4 text-muted-foreground" />
                <span>
                  RDV :{" "}
                  {new Intl.DateTimeFormat("fr-CA", {
                    weekday: "short",
                    day: "numeric",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                    timeZone: "America/Toronto",
                  }).format(client.rdvAt)}
                </span>
              </div>
            )}
            {client.notes && (
              <p className="whitespace-pre-wrap border-t pt-3 text-muted-foreground">
                {client.notes}
              </p>
            )}
            <div className="border-t pt-3">
              <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Bot Messenger / Instagram</p>
              <Suspense fallback={<p className="text-xs text-muted-foreground">Vérification…</p>}>
                <BotsSociauxFiche phone={client.phone ?? originLead?.phone} email={client.email} chemin={`/clients/${client.id}`} />
              </Suspense>
            </div>
            <ReglagesClient
              clientId={client.id}
              users={userOptions}
              responsableId={client.assignedToId}
              attenteDe={client.attenteDe}
              attenteNote={client.attenteNote}
              attenteDepuis={client.attenteDepuis}
              prochainSuiviLe={client.prochainSuiviLe}
              prochainSuiviNote={client.prochainSuiviNote}
              priorite={client.priorite}
            />
            <ClientQuickActions
              clientId={client.id}
              currentStatut={client.statut}
              currentRdvAt={client.rdvAt}
            />
            {(() => {
              const ouvert = client.leads.find((l) => !leadFerme(l));
              return <NouveauProjetClient clientId={client.id} leadOuvert={ouvert ? { id: ouvert.id, titre: ouvert.title, etape: libelleEtapeLead[ouvert.stage] } : null} />;
            })()}
          </CardContent>
        </Card>

        <div className="space-y-6 lg:col-span-2">
          {/* Notes et appels : visibles d'emblée sur la fiche (L'admin, 2026-11-20) — avant, cachées dans l'onglet Activité. */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <StickyNote className="h-4 w-4 text-muted-foreground" />
                Notes et appels
                {client.activities.length > 0 && (
                  <span className="rounded-full bg-primary/15 px-1.5 text-xs font-normal">{client.activities.length}</span>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <AddNoteForm action={addClientActivity.bind(null, client.id)} defaultType="APPEL" />
              <div className="max-h-[28rem] overflow-y-auto pr-1">
                <ActivityList
                  activities={client.activities.map((a) => ({
                    id: a.id,
                    type: a.type,
                    contenu: a.contenu,
                    createdAt: a.createdAt,
                    userName: a.user?.name,
                  }))}
                />
              </div>
            </CardContent>
          </Card>

          <EtapesDossier
            base={`/clients/${client.id}`}
            nombres={{ mesures: nbFiches, materiaux: nbPlanches, rendus: rendus.length, soumissions: devisDossier.length + estimationsEnCours.length }}
            creer={{ mesures: `/clients/${client.id}?onglet=fiches`, materiaux: `/clients/${client.id}?onglet=materiaux`, rendu: `/clients/${client.id}/rendu`, soumission: nouvelleSoumission }}
            dossiers={dossiers}
          />
          <Tabs
            key={searchParams.onglet ?? ""}
            defaultValue={(() => { const o = searchParams.onglet ? ALIAS_ONGLET[searchParams.onglet] ?? searchParams.onglet : null; return o && ONGLETS_CLIENT.includes(o) ? o : "projets"; })()}
          >
            <TabsList className="flex-wrap h-auto">
              <TabsTrigger value="projets">Projets ({client.projects.length})</TabsTrigger>
              <TabsTrigger value="devis">Soumissions ({devisDossier.length + estimationsEnCours.length})</TabsTrigger>
              <TabsTrigger value="rendus">Rendus ({rendus.length})</TabsTrigger>
              <TabsTrigger value="photos">Photos ({photos.length})</TabsTrigger>
              <TabsTrigger value="messages">
                Messages {messagesClient.length > 0 && <span className="ml-1 rounded-full bg-primary/15 px-1.5 text-xs">{messagesClient.length}</span>}
              </TabsTrigger>
              <TabsTrigger value="documents">Documents ({client.documents.length})</TabsTrigger>
              <TabsTrigger value="fiches">Mesures</TabsTrigger>
              <TabsTrigger value="materiaux">Matériaux</TabsTrigger>
              <TabsTrigger value="historique">Historique</TabsTrigger>
            </TabsList>

            <TabsContent value="projets">
              <Card>
                <CardContent className="p-0">
                  {client.projects.length === 0 ? (
                    <p className="py-8 text-center text-sm text-muted-foreground">
                      Aucun projet.
                    </p>
                  ) : (
                    <ul className="divide-y">
                      {client.projects.map((p) => (
                        <li key={p.id}>
                          <Link
                            href={`/projets/${p.id}`}
                            className="flex items-center justify-between p-4 hover:bg-muted/50"
                          >
                            <span className="font-medium">{p.name}</span>
                            <Badge variant={projectStatusVariant[p.status]}>
                              {projectStatusLabel[p.status]}
                            </Badge>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>
            </TabsContent>


            <TabsContent value="devis">
              <Card>
                <CardContent className="p-0">
                  <EstimationsDossier estimations={estimationsEnCours} nouvelle={nouvelleSoumission} rendu={`/clients/${client.id}/rendu`} />
                  {devisDossier.length === 0 ? (
                    <p className="py-8 text-center text-sm text-muted-foreground">
                      Aucune soumission envoyée.
                    </p>
                  ) : (
                    <ul className="divide-y">
                      {devisDossier.map((q) => (
                        <li key={q.id}>
                          <Link
                            href={`/devis/${q.id}`}
                            className="flex items-center justify-between p-4 hover:bg-muted/50"
                          >
                            <span>
                              <span className="font-medium">{libelleDevis(q.numero, q.titre)}</span>
                              {q.clientId !== client.id && (
                                <span className="ml-2 text-xs text-muted-foreground">
                                  {mentionViaLead(q.lead?.title ?? "—")}
                                </span>
                              )}
                            </span>
                            <span className="flex items-center gap-3">
                              <span className="text-sm">{formatCAD(Number(q.total))}</span>
                              <Badge variant={quoteStatusVariant[q.status]}>
                                {quoteStatusLabel[q.status]}
                              </Badge>
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="messages">
              <div className="space-y-4">
            {originLead && (
                <Card>
                  <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
                    <CardTitle className="text-base">Conversation {client.leads.length > 1 ? `(${client.leads.length} demandes)` : "SMS (lead d'origine)"}</CardTitle>
                    {client.leads.length > 1 ? (
                      <span className="flex flex-wrap gap-2 text-xs text-muted-foreground">
                        {client.leads.map((l) => (
                          <Link key={l.id} href={`/leads/${l.id}`} className="hover:underline">{filDe.get(l.id)} →</Link>
                        ))}
                      </span>
                    ) : (
                      <Link href={`/leads/${originLead.id}`} className="text-xs text-muted-foreground hover:underline">Voir le lead →</Link>
                    )}
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {messagesClient.length === 0 ? (
                      <p className="py-6 text-center text-sm text-muted-foreground">Aucun message SMS.</p>
                    ) : (
                      <>
                      {messagesTronques && (
                        <p className="text-center text-xs text-muted-foreground" data-messages-tronques>
                          Messages plus anciens : voir la fiche du lead{originLead && <> (<Link href={`/leads/${originLead.id}`} className="hover:underline">ouvrir</Link>)</>}.
                        </p>
                      )}
                      {messagesClient.map((m, i) => {
                        const inbound = m.direction === "INBOUND";
                        const nouveauFil = plusieursFils && (i === 0 || messagesClient[i - 1].leadId !== m.leadId);
                        return (
                          <div key={m.id}>
                            {nouveauFil && (
                              <p className="pt-2 text-center text-xs text-muted-foreground" data-fil-lead={m.leadId}>
                                <Link href={`/leads/${m.leadId}`} className="hover:underline">{filDe.get(m.leadId) ?? "Lead"}</Link>
                              </p>
                            )}
                            <div className={cn("flex", inbound ? "justify-start" : "justify-end")}>
                              <div className={cn("max-w-[80%] rounded-2xl px-3 py-2 text-sm", inbound ? "bg-muted" : "bg-primary text-primary-foreground")}>
                                <div className="mb-0.5 flex items-center gap-1 text-xs opacity-70">
                                  {inbound ? <User className="h-3 w-3" /> : <Bot className="h-3 w-3" />}
                                  {inbound ? "Client" : m.aiGenerated ? libelleIa : "Vous"} · {formatDateTime(m.createdAt)}
                                </div>
                                <p className="whitespace-pre-wrap">{sansRenvoisImages(m.body)}</p>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                      </>
                    )}
                  </CardContent>
                </Card>
            )}
                {(["Messenger", "Instagram"] as const).map((canal) => (
                  <Card key={canal}>
                    <CardHeader className="pb-2"><CardTitle className="text-base">{canal}</CardTitle></CardHeader>
                    <CardContent className="pt-0">
                      <Suspense fallback={<p className="py-6 text-center text-sm text-muted-foreground">Chargement de {canal}…</p>}>
                        <FilSocialFiche phone={client.phone ?? originLead?.phone} email={client.email} chemin={`/clients/${client.id}`} canal={canal} />
                      </Suspense>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </TabsContent>

            <TabsContent value="rendus">
              <Card>
                <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
                  <CardTitle className="text-base">Rendus IA</CardTitle>
                  <Link href={`/clients/${client.id}/rendu`}>
                    <Button size="sm" variant="outline"><Plus className="h-4 w-4" /> Nouveau rendu</Button>
                  </Link>
                </CardHeader>
                <CardContent>
                  {rendus.length === 0 ? (
                    <p className="py-8 text-center text-sm text-muted-foreground">
                      Aucun rendu pour ce client. « Nouveau rendu » : photo de la pièce, rendu IA, et il s&apos;enregistre ici.
                    </p>
                  ) : (
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3" data-rendus-client>
                      {rendus.map((d) => (
                        <a key={d.id} href={`/api/files/${d.id}`} target="_blank" rel="noreferrer" className="group block overflow-hidden rounded-lg border" title={d.nom}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={`/api/files/${d.id}?w=400`} alt={d.nom} className="aspect-square w-full object-cover transition-transform duration-300 group-hover:scale-105" />
                          <p className="truncate border-t px-2 py-1 text-xs text-muted-foreground">{d.final && <span className="text-primary" title="Rendu final d'une soumission ou d'un projet">★ </span>}{d.nom}</p>
                        </a>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="photos">
              <Card>
                <CardContent className="space-y-4 pt-6">
                  <AjouterPhotos cible={{ clientId: client.id }} />
                  {photos.length > 0 ? (
                    <PhotosLead photos={photos} />
                  ) : (
                    <p className="text-sm text-muted-foreground">Aucune photo pour l'instant. Ajoute celles du chantier tel qu'il est, avant la soumission : pas besoin de créer un projet.</p>
                  )}
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="fiches">
              <FichesCarte clientId={client.id} projets={projetsDossier} />
            </TabsContent>

            <TabsContent value="materiaux">
              <PlanchesCarte clientId={client.id} projets={projetsDossier} />
              <ConfigurateursCarte clientId={client.id} />
            </TabsContent>

            <TabsContent value="documents">
              <DocumentsPanel
                documents={client.documents.map((d) => ({
                  id: d.id,
                  nom: d.nom,
                  type: d.type,
                  createdAt: d.createdAt,
                  uploadedByName: d.uploadedBy?.name ?? null,
                }))}
                target={{ clientId: client.id }}
              />
            </TabsContent>

            <TabsContent value="historique">
              <Card>
                <CardContent className="pt-6">
                  <AuditTrail entityType="CLIENT" entityId={client.id} />
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </div>
  );
}
