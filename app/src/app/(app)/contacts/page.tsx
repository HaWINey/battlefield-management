import Link from "next/link";
import { Suspense } from "react";
import { FileText, Loader2, MessageSquare, Plus, Sparkles, Target, UserPlus, Users, Wand2 } from "lucide-react";
import { prismaOrg } from "@/lib/organisation/db";
import { getIdentite } from "@/lib/organisation/parametres";
import { requireRole } from "@/lib/session";
import { getUsersForSelect } from "@/lib/queries";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { LeadsBoard, type BoardLead } from "../leads/leads-board";
import { appelsSansReponse } from "@/lib/leads/appels";
import { derniersTextosSortants, infoAppelCarte } from "@/lib/leads/appel-carte";
import { prochainsPas } from "@/lib/leads/prochain-pas";
import { detailsPourAffichage, resumeCompact } from "@/lib/leads/details";
import { ClientsTable, type ClientRow } from "../clients/clients-table";
import { NouveauClient } from "./nouveau-client";
import { OngletsClients } from "./onglets-clients";
import { ongletDepuis } from "./onglets";
import { mesurer } from "@/lib/perf/mesure";
import { comptesLeads, listesACharger, whereLeadsActifs, whereLeadsNouveaux } from "./chargement";
import { QuotesTable, type QuoteRow } from "../devis/quotes-table";
import { MarquerVu, Pastille } from "@/components/pastilles";
import { nouveauDepuis } from "@/lib/pastilles";
import { categoriesDe } from "@/lib/leads/categorie";
import { ListeEstimations } from "../estimations/liste-estimations";
import { etatFonction } from "@/lib/acces/garde";
import { reglagesDe } from "@/lib/reglages";
import { CLE_REGLAGE_SEUILS, PREFIXE_RAPPEL, debutEtapeHistorique, etatEtape, lireSeuils, type ChangementEtape } from "@/lib/tableau-bord/regles";

/**
 * Section « Clients » (servie sous /clients) : Leads | Clients acquis | Devis | Estimations (+ lien Messages, L4-06).
 * L'onglet vient de ?tab= (onglets.ts) : sans ?tab= → Clients acquis ; le menu demande ?tab=leads.
 */
export default async function ContactsPage(props: { searchParams?: { tab?: string | string[] } }) {
  // L10-01 : chargement journalisé s'il est lent (route = gabarit + onglet, sans donnée personnelle).
  return mesurer("page", `/clients?tab=${ongletDepuis(props.searchParams?.tab)}`, () => pageClients(props));
}

async function pageClients({ searchParams }: { searchParams?: { tab?: string | string[] } }) {
  const user = await requireRole("ADMIN", "OFFICE");
  // L10-05 : seule la liste de l'onglet affiché est lue (les onglets naviguent par le serveur, onglets-clients.tsx) ;
  // tuiles et compteurs des autres onglets par count(). Une seule vague de lectures indépendantes.
  const onglet = ongletDepuis(searchParams?.tab);
  const charge = listesACharger(onglet);
  const maintenant = new Date();
  const { db, orgId } = await prismaOrg();

  const [
    { nom: nomEntreprise, signature },
    // Lu AVANT que l'onglet marque « vu » : les leads arrivés depuis la dernière visite gardent leur point.
    leadsNouveauxDepuis,
    etatEstimateur,
    etatRendus,
    users,
    leads,
    clientsComplets,
    clientsNoms,
    quotes,
    types,
    seuilsBruts,
    nbLeadsActifs,
    nbNouveaux7j,
    nbDevis,
    nbDevisEnAttente,
  ] = await Promise.all([
    getIdentite(),
    charge.leads ? nouveauDepuis(user.id, user.role, "leads") : Promise.resolve(null),
    etatFonction("estimateur_v2"),
    charge.leads ? etatFonction("ia_visualiseur") : Promise.resolve(null),
    // Formulaire « Nouveau » (toutes les vues)
    getUsersForSelect(),
    // Pipeline
    charge.leads
      ? db.lead.findMany({
          where: { archivedAt: null },
          orderBy: { updatedAt: "desc" },
          include: {
            client: { select: { name: true } },
            // Employé : le nom seulement (jamais l'objet User complet).
            assignedTo: { select: { name: true } },
            contacts: { orderBy: { ordre: "asc" }, take: 1, select: { nom: true, email: true } },
            categorieTravaux: { select: { id: true, libelle: true, couleur: true, icone: true } },
            appointments: { where: { statut: "CONFIRME", dateHeure: { gte: maintenant } }, select: { id: true }, take: 1 },
            // Temps dans la colonne (2026-12-03) : dernière activité (repli), rappel des étapes en pause, choix 3D reçus.
            activities: { orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
            todos: { where: { statut: { not: "FAIT" }, titre: { startsWith: PREFIXE_RAPPEL } }, select: { echeance: true }, orderBy: { echeance: "asc" }, take: 1 },
            configurateurs: { where: { statut: "CHOIX_RECUS" }, select: { id: true }, take: 1 },
            planchesMateriaux: { where: { avisStatut: "APPROUVEE" }, select: { id: true }, take: 1 },
          },
        })
      : Promise.resolve(null),
    // Clients : la liste complète (colonnes affichées) sur leur onglet, sinon id + nom pour le formulaire « Nouveau ».
    charge.clients
      ? db.client.findMany({
          orderBy: { name: "asc" },
          select: {
            id: true, name: true, type: true, city: true, phone: true, email: true, assignedToId: true,
            attenteDe: true, attenteDepuis: true, prochainSuiviLe: true, priorite: true, statut: true,
            _count: { select: { projects: true, quotes: true } },
            contacts: { orderBy: { ordre: "asc" }, take: 1, select: { nom: true, telephone: true } },
            assignedTo: { select: { name: true } },
          },
        })
      : Promise.resolve(null),
    charge.clients ? Promise.resolve(null) : db.client.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    // Devis
    charge.devis
      ? db.quote.findMany({
          orderBy: { createdAt: "desc" },
          select: {
            id: true, numero: true, titre: true, status: true, total: true, dateValidite: true,
            client: { select: { name: true } }, lead: { select: { title: true } },
          },
        })
      : Promise.resolve(null),
    // Types de travaux (plan 18, T1.6) : filtre du tableau et de la liste
    charge.leads ? categoriesDe(orgId, { actifsSeulement: true }) : Promise.resolve([]),
    charge.leads ? reglagesDe(orgId).lire(CLE_REGLAGE_SEUILS) : Promise.resolve(null),
    // Compteurs des tuiles et des onglets quand la liste n'est pas lue (mêmes filtres, chargement.ts).
    charge.leads ? Promise.resolve(0) : db.lead.count({ where: whereLeadsActifs() }),
    charge.leads ? Promise.resolve(0) : db.lead.count({ where: whereLeadsNouveaux(maintenant) }),
    charge.devis ? Promise.resolve(0) : db.quote.count(),
    charge.devis ? Promise.resolve(0) : db.quote.count({ where: { status: "ENVOYE" } }),
  ]);
  const typesFiltre = types.map(({ id, libelle, couleur, icone }) => ({ id, libelle, couleur, icone }));
  const seuils = lireSeuils(seuilsBruts);

  const clientsForSelect = (clientsComplets ?? clientsNoms ?? []).map((c) => ({ id: c.id, label: c.name }));

  // Onglet Leads : ce qui dépend de la liste (identifiants), en une deuxième vague.
  let board: BoardLead[] = [];
  if (leads) {
    const ids = leads.map((l) => l.id);
    const [appelsParLead, changements, pasParLead, textosParLead] = await Promise.all([
      appelsSansReponse(ids),
      ids.length ? db.leadEtapeChangement.findMany({ where: { leadId: { in: ids } }, select: { leadId: true, de: true, le: true } }) : [],
      prochainsPas(leads, maintenant),
      derniersTextosSortants(ids),
    ]);
    const changementsParLead = new Map<string, ChangementEtape[]>();
    for (const c of changements) changementsParLead.set(c.leadId, [...(changementsParLead.get(c.leadId) ?? []), c]);
    const tempsEtape = (l: NonNullable<typeof leads>[number]) => {
      const { depuis, estime } = debutEtapeHistorique(changementsParLead.get(l.id) ?? [], l.createdAt, l.activities[0]?.createdAt ?? null);
      return { ...etatEtape({ stage: l.stage, depuis, rdvAt: l.rdvAt, rappelLe: l.todos[0]?.echeance ?? null }, maintenant, seuils), estime };
    };
    board = leads.map((l) => ({
      id: l.id, title: l.title, stage: l.stage,
      clientName: l.client?.name ?? null,
      contactName: l.contacts[0]?.nom ?? null,
      valeurEstimee: l.valeurEstimee ? Number(l.valeurEstimee) : null,
      assigneeId: l.assignedToId ?? null,
      attenteDe: l.attenteDe ?? null,
      attenteNote: l.attenteNote ?? null,
      attenteDepuis: l.attenteDepuis?.toISOString() ?? null,
      assigneeName: l.assignedTo?.name ?? null,
      nouveau: leadsNouveauxDepuis != null && l.createdAt > leadsNouveauxDepuis,
      demande: resumeCompact(detailsPourAffichage(l), 110),
      categorie: l.categorieTravaux,
      rdvAVenir: (!!l.rdvAt && l.rdvAt >= maintenant) || l.appointments.length > 0,
      adresse: [l.address, l.city].filter(Boolean).join(", ") || null,
      aCourriel: !!l.contacts[0]?.email,
      appels: appelsParLead.get(l.id) ?? null,
      etape: tempsEtape(l),
      choixRecus: l.configurateurs.length > 0 || l.planchesMateriaux.length > 0,
      prochainPas: pasParLead.get(l.id) ?? null,
      appel: infoAppelCarte(l, { appelsSansReponse: appelsParLead.get(l.id)?.n ?? 0, signature, dernierTextoSortant: textosParLead.get(l.id) ?? null }),
    }));
  }

  const clientRows: ClientRow[] = (clientsComplets ?? []).map((c) => ({
    id: c.id, name: c.name, type: c.type,
    contactName: c.contacts[0]?.nom ?? null,
    city: c.city, phone: c.phone ?? c.contacts[0]?.telephone ?? null,
    email: c.email, projets: c._count.projects, devis: c._count.quotes,
    responsableId: c.assignedToId, responsable: c.assignedTo?.name ?? null,
    attenteDe: c.attenteDe, attenteDepuis: c.attenteDepuis?.toISOString() ?? null,
    prochainSuiviLe: c.prochainSuiviLe?.toISOString() ?? null, priorite: c.priorite,
    statut: c.statut,
  }));

  const quoteRows: QuoteRow[] = (quotes ?? []).map((q) => ({
    id: q.id, numero: q.numero, titre: q.titre,
    clientName: q.client?.name ?? (q.lead ? `${q.lead.title} (lead)` : "—"),
    status: q.status, total: Number(q.total),
    dateValidite: q.dateValidite ? q.dateValidite.toISOString() : null,
  }));

  // L2A-11 : « actifs » = en vente ; les chantiers (En cours, Fini) ne comptent plus, comme pour le prochain pas.
  const comptes = leads ? comptesLeads(leads, maintenant) : { actifs: nbLeadsActifs, nouveaux7j: nbNouveaux7j };
  const activeLeads = comptes.actifs;
  const nouveaux7j = comptes.nouveaux7j;
  const nbClients = clientsForSelect.length;
  const nbQuotes = quotes ? quotes.length : nbDevis;
  const devisEnAttente = quotes ? quotes.filter((q) => q.status === "ENVOYE").length : nbDevisEnAttente;
  // Onglet pas encore rendu par le serveur (le temps que la navigation arrive) : simple attente.
  const chargement = (
    <p className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Chargement…</p>
  );

  return (
    <div>
      <PageHeader
        title="Clients"
        eyebrow={`Ventes · ${nomEntreprise}`}
        description={`${activeLeads} leads actifs · ${nbClients} clients acquis · ${nbQuotes} devis`}
        stats={[
          { label: "Leads actifs", valeur: activeLeads, icone: <Target />, href: "/clients?tab=leads" },
          { label: "Nouveaux (7 jours)", valeur: nouveaux7j, icone: <UserPlus />, positif: nouveaux7j > 0, href: "/clients?tab=leads" },
          { label: "Clients acquis", valeur: nbClients, icone: <Users />, href: "/clients?tab=clients" },
          { label: "Devis en attente", valeur: devisEnAttente, icone: <FileText />, href: "/clients?tab=devis" },
        ]}
      >
        {/* Un seul point d'entrée : nouvelle demande (lead), scan d'une demande, ou client déjà acquis. */}
        <NouveauClient clients={clientsForSelect} users={users} />
        <Button asChild variant="outline" size="sm"><Link href="/devis/a-signer">Soumissions à signer</Link></Button>
        <Button asChild variant="ghost" size="sm"><Link href="/clients/doublons">Doublons</Link></Button>
        <Link href="/devis/nouveau">
          <Button variant="outline" size="sm"><Plus className="h-4 w-4" /> Devis</Button>
        </Link>
        <Link href="/estimations/nouvelle">
          <Button size="sm"><Sparkles className="h-4 w-4" /> Soumission</Button>
        </Link>
      </PageHeader>

      <OngletsClients>
        <TabsList className="mb-3 h-auto flex-wrap">
          <TabsTrigger value="leads">Leads ({activeLeads})<Pastille cles="leads" className="ml-1.5" /></TabsTrigger>
          <TabsTrigger value="clients">Clients acquis ({nbClients})</TabsTrigger>
          <TabsTrigger value="devis">Devis ({nbQuotes})<Pastille cles="devis" className="ml-1.5" /></TabsTrigger>
          {etatEstimateur !== "refuse" && <TabsTrigger value="estimations">Estimations</TabsTrigger>}
          {/* L4-06 : l'onglet Conversations est devenu la boîte « À répondre » (/messages). */}
          <Link href="/messages" className="inline-flex items-center gap-1 rounded-sm px-3 py-1.5 text-sm font-medium text-muted-foreground hover:text-foreground">
            <MessageSquare className="h-4 w-4" /> Messages<Pastille cles="messages" className="ml-1.5" />
          </Link>
        </TabsList>

        <TabsContent value="leads" className="mt-0">
          {!charge.leads ? chargement : (<>
          <MarquerVu cle="leads" />
          {/* Rendu IA sans dossier (démonstration, essai) : la page /rendus n'est plus dans le menu. */}
          <LeadsBoard
            leads={board}
            types={typesFiltre}
            seuils={seuils}
            actions={etatRendus !== "refuse" ? (
              <Link href="/rendus"><Button variant="outline" size="sm"><Wand2 className="h-4 w-4" /> Rendu rapide (sans client)</Button></Link>
            ) : undefined}
          />
          </>)}
        </TabsContent>

        <TabsContent value="clients">
          {charge.clients ? <ClientsTable clients={clientRows} moi={user.id} /> : chargement}
        </TabsContent>

        <TabsContent value="devis">
          {charge.devis ? (<>
            <MarquerVu cle="devis" />
            <QuotesTable quotes={quoteRows} />
          </>) : chargement}
        </TabsContent>

        {etatEstimateur !== "refuse" && (
          <TabsContent value="estimations">
            {!charge.estimations ? chargement : <Suspense fallback={<p className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Chargement des estimations…</p>}>
              <ListeEstimations />
            </Suspense>}
          </TabsContent>
        )}
      </OngletsClients>
    </div>
  );
}
