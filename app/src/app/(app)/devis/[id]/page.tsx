import { notFound } from "next/navigation";
import Link from "next/link";
import { Download, Mail, Pencil, Sparkles, FileText } from "lucide-react";
import { prismaOrg } from "@/lib/organisation/db";
import { requireRole } from "@/lib/session";
import { quoteStatusLabel, quoteStatusVariant } from "@/lib/labels";
import { cn, formatCAD, formatDate, formatDateTime } from "@/lib/utils";
import { resumeVuesSoumission } from "@/lib/soumission-vues";
import { publicSignUrlApercuEquipe } from "@/lib/public-link";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ConfirmDeleteButton } from "@/components/confirm-delete-button";
import { AuditTrail } from "@/components/audit-trail";
import { QuoteStatusActions } from "./status-actions";
import { BrouillonActions } from "./brouillon-actions";
import { refusRegeneration } from "@/lib/estimate/generer-soumission";
import { pdfPerime } from "@/lib/soumissions/pdf-perime";
import { getOrgId } from "@/lib/organisation/contexte";
import { integrationDe } from "@/lib/organisation/integrations";
import { QuotePdfUpload } from "./quote-pdf-upload";
import { GanttButton } from "./gantt-button";
import { ModifierClaudeButton } from "./modifier-claude-button";
import { FacturerButton } from "./facturer-button";
import { facturesVersementSoumission } from "@/lib/projects/versements";
import { deleteQuote } from "../actions";
import { TitreDevis } from "../titre-devis";
import { AffichagePrixDevis } from "../affichage-prix-devis";
import { RabaisDevis } from "../rabais-devis";
import { etatRabaisDevis } from "@/lib/devis-rabais";
import { affichagePrixEffectif } from "@/lib/soumission-affichage-prix";
import { libelleDevis } from "@/lib/devis-titre";
import { LIBELLE_TYPE_SOUMISSION, typeEffectif } from "@/lib/soumission-types";
import { demarrageActif } from "@/lib/projects/sans-soumission";
import { DateDebutProposee } from "@/components/demarrage-projet/date-proposee";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { journal } from "@/lib/journal";
import { chargerContrat, type EtatContrat } from "@/lib/contrat/service";
import { LIBELLE_STATUT, type StatutContrat } from "@/lib/contrat/empreinte";
import { OngletContrat } from "./contrat/onglet-contrat";
import { AnnulerSigneeButton, NotesDevisSignee } from "./soumission-signee";
import { PretEnvoi } from "./pret-envoi";
import { ChangerProjetDevis } from "./changer-projet";
import { chargerPretEnvoi } from "@/lib/soumissions/pret-envoi";
import { donneesApercuEnvoi } from "./courriel/donnees";
import { modeSignatureDevis, notePhotoContratPapier } from "@/lib/soumissions/acceptation-regles";

/** Onglets de la fiche qu'un lien peut ouvrir directement (`?onglet=contrat`). */
const ONGLETS = ["soumission", "contrat", "historique"] as const;
/** Pastille du statut du contrat sur l'onglet (mêmes couleurs que les badges success / warning / destructive). */
const PASTILLE_STATUT: Record<StatutContrat, string> = {
  A_FAIRE: "bg-warning text-white",
  VALIDE: "bg-success text-white",
  A_REVALIDER: "bg-destructive text-destructive-foreground",
};

export default async function DevisDetailPage({ params, searchParams }: { params: { id: string }; searchParams?: { onglet?: string; envoi?: string } }) {
  const utilisateur = await requireRole("ADMIN", "OFFICE");

  const quote = await (await prismaOrg()).db.quote.findUnique({
    where: { id: params.id },
    include: {
      client: true,
      lead: { include: { contacts: { orderBy: { ordre: "asc" }, take: 1 } } },
      project: true,
      lignes: { orderBy: { ordre: "asc" } },
      invoice: { select: { id: true, numero: true } },
    },
  });
  if (!quote) notFound();
  // Soumission tirée d'une estimation (estimateur V2) : modifiable avec le chat de Claude.
  const deEstimation = !quote.signedAt && (await (await prismaOrg()).db.estimate.count({ where: { quoteId: quote.id } })) > 0;
  const vues = await resumeVuesSoumission(quote.id);
  // Module 16 : date de début convenue avant la signature (devis non signé seulement, fonction active).
  const dateProposee = !quote.signedAt && !quote.brouillonAnnuleLe && (quote.status === "BROUILLON" || quote.status === "ENVOYE") && (await demarrageActif());
  // Plan 22 : contrat d'entreprise + garantie (null = organisation sans contrat → pas d'onglet). Les lignes de
  // garantie suggérées sont écrites à l'ouverture (ecrire: true), comme dans les actions du contrat.
  let contrat: EtatContrat | null = null;
  let contratEnErreur = false;
  try {
    contrat = await chargerContrat(quote.id, { ecrire: true });
  } catch (e) {
    journal.error(`[contrat] chargement de l'onglet Contrat (soumission ${quote.id})`, e);
    contratEnErreur = true;
  }
  const ongletContrat = !!contrat || contratEnErreur;
  const demande = (ONGLETS as readonly string[]).includes(searchParams?.onglet ?? "") ? searchParams!.onglet! : "soumission";
  const ongletInitial = demande === "contrat" && !ongletContrat ? "soumission" : demande;
  const refusRegen = refusRegeneration({ ...quote, vues: vues.nombre }) ?? (quote.aiDraft === null && !deEstimation ? "Devis manuel : pas de PDF généré à refaire." : null);
  // L4-10 : panneau « Prêt à envoyer » (brouillon) ; ligne « Envoyée le … » (envoyée, pas signée).
  const brouillonActif = quote.status === "BROUILLON" && !quote.brouillonAnnuleLe && !quote.signedAt;
  const pret = brouillonActif ? await chargerPretEnvoi(quote.id, { contrat: contratEnErreur ? "erreur" : contrat }) : null;
  const apercuEnvoi = pret ? await donneesApercuEnvoi(quote) : null;
  const prochaineRelance =
    quote.status === "ENVOYE" && !quote.signedAt
      ? await (await prismaOrg()).db.scheduledJob.findFirst({
          where: { type: "SUIVI_SOUMISSION", status: "PENDING", payload: { path: ["quoteId"], equals: quote.id } },
          orderBy: { runAt: "asc" },
          select: { runAt: true },
        })
      : null;
  // Fusion de projets 3.2 : soumission signée rattachée à un projet → « Changer de projet » (autres projets du même client).
  const projetsDuClient = quote.signedAt && quote.projectId && quote.clientId
    ? (await (await prismaOrg()).db.project.findMany({ where: { clientId: quote.clientId, archivedAt: null, id: { not: quote.projectId } }, select: { id: true, name: true }, orderBy: { name: "asc" } })).map((p) => ({ id: p.id, nom: p.name }))
    : null;
  // L4-14 : signée en ligne (signature tracée) ou sur papier (photo du contrat, si jointe).
  const modeSignature = modeSignatureDevis(quote);
  const photoContrat =
    modeSignature === "papier"
      ? await (await prismaOrg()).db.document.findFirst({ where: { categorie: "CONTRAT", note: notePhotoContratPapier(quote.numero) }, orderBy: { createdAt: "desc" }, select: { id: true } })
      : null;

  return (
    <div>
      <PageHeader
        title={libelleDevis(quote.numero, quote.titre)}
        description={
          quote.client ? (
            <Link href={`/clients/${quote.client.id}`} className="hover:underline">
              {quote.client.name}
            </Link>
          ) : quote.lead ? (
            <Link href={`/leads/${quote.lead.id}`} className="hover:underline">
              {quote.lead.title} <span className="text-muted-foreground">(lead)</span>
            </Link>
          ) : (
            "—"
          )
        }
      >
        <Badge variant={quoteStatusVariant[quote.status]}>
          {quote.brouillonAnnuleLe ? "Brouillon annulé" : quoteStatusLabel[quote.status]}
        </Badge>
        {quote.aiDraft !== null && (
          <Badge variant="outline">{LIBELLE_TYPE_SOUMISSION[typeEffectif(quote.typeSoumission)]}</Badge>
        )}
        <a href={`/api/export/devis/${quote.id}`} target="_blank" rel="noreferrer">
          <Button variant="outline" size="sm">
            <Download className="h-4 w-4" /> PDF
          </Button>
        </a>
        <Link href={`/devis/${quote.id}/courriel`} title="Voir le courriel et le texto que le client recevra (rien n'est envoyé)">
          <Button variant="outline" size="sm">
            <Mail className="h-4 w-4" /> Aperçu du courriel
          </Button>
        </Link>
        {/* Lot 1 (L1-03) : soumission signée gelée → ni « Modifier », ni « Supprimer », ni téléversement, ni statut. */}
        {!quote.signedAt && (
          <Link href={`/devis/${quote.id}/modifier`}>
            <Button variant="outline" size="sm">
              <Pencil className="h-4 w-4" /> Modifier
            </Button>
          </Link>
        )}
        {deEstimation && <ModifierClaudeButton quoteId={quote.id} />}
        {!quote.signedAt && !deEstimation && (
          <Link href={`/devis/${quote.id}/modifier-ia`}>
            <Button variant="outline" size="sm">
              <Sparkles className="h-4 w-4" /> Modifier avec l&apos;IA
            </Button>
          </Link>
        )}
        {!quote.projectId && Array.isArray(quote.estimationDetails) && quote.estimationDetails.length > 0 && (
          <GanttButton quoteId={quote.id} />
        )}
        {quote.invoice ? (
          <Link href={`/comptabilite/factures/${quote.invoice.id}`}>
            <Button variant="outline" size="sm">
              <FileText className="h-4 w-4" /> Facture {quote.invoice.numero}
            </Button>
          </Link>
        ) : (
          // L2B-18 : soumission déjà facturée par versements → pas de facture à 100 % (onglet Argent du projet).
          quote.status === "ACCEPTE" && quote.clientId && (await facturesVersementSoumission((await prismaOrg()).db, quote)).length === 0 && <FacturerButton quoteId={quote.id} />
        )}
        {!quote.signedAt && <ConfirmDeleteButton action={deleteQuote.bind(null, quote.id)} redirectTo="/devis" />}
      </PageHeader>
      <div className="mb-4">
        <TitreDevis quoteId={quote.id} titre={quote.titre} />
      </div>
      {!quote.signedAt && (
        <div className="mb-4">
          <AffichagePrixDevis
            quoteId={quote.id}
            valeur={quote.affichagePrixOptions}
            entreprise={affichagePrixEffectif(null, (await (await prismaOrg()).db.organizationSettings.findFirst({ select: { affichagePrixOptions: true } }))?.affichagePrixOptions)}
          />
        </div>
      )}

      {await (async () => {
        const etat = await etatRabaisDevis(quote.id);
        return etat ? <div className="mb-4"><RabaisDevis quoteId={quote.id} etat={etat} signee={!!quote.signedAt} /></div> : null;
      })()}

      {pret && apercuEnvoi && (
        <PretEnvoi
          quoteId={quote.id}
          numero={quote.numero}
          etat={pret.etat}
          destinataire={pret.entree.destinataires}
          textoPossible={pret.entree.textosActifs && !!pret.entree.destinataires.phone && !pret.entree.texteDesabonne}
          apercu={apercuEnvoi}
          contrat={contrat ? <OngletContrat etat={contrat} /> : null}
          refusRegeneration={refusRegen}
          lienCoordonnees={quote.client ? `/clients/${quote.client.id}` : quote.lead ? `/leads/${quote.lead.id}` : null}
          focus={searchParams?.envoi === "1"}
        />
      )}
      {quote.status === "ENVOYE" && !quote.signedAt && (
        <p className="mb-4 rounded-lg border px-4 py-3 text-sm" data-envoi-fait>
          <span className="font-medium">Envoyée{quote.premierEnvoiLe ? ` le ${formatDateTime(quote.premierEnvoiLe)}` : ""}</span>
          <span className="text-muted-foreground">
            {" "}· {vues.nombre > 0 ? `ouverte ${vues.nombre} fois` : "pas encore ouverte"}
            {" "}· {prochaineRelance ? `prochaine relance : ${formatDateTime(prochaineRelance.runAt)}` : "aucune relance prévue"}
          </span>
        </p>
      )}

      <div className="mb-4">
        {quote.brouillonAnnuleLe ? (
          <p className="text-sm text-muted-foreground">Brouillon annulé le {quote.brouillonAnnuleLe.toLocaleDateString("fr-CA", { timeZone: "America/Toronto" })} : jamais envoyé, archivé.</p>
        ) : quote.signedAt ? (
          <div className="flex flex-wrap items-center gap-3 text-sm" data-soumission-gelee>
            <span className="text-muted-foreground">
              {quote.status === "REFUSE" ? "Soumission signée puis annulée : figée." : "Soumission signée : figée (un changement = un avenant ou une nouvelle soumission)."}
            </span>
            {utilisateur.role === "SUPERADMIN" && quote.status !== "REFUSE" && <AnnulerSigneeButton quoteId={quote.id} numero={quote.numero} />}
          </div>
        ) : (
          <QuoteStatusActions id={quote.id} current={quote.status} textosActifs={!!(await integrationDe(await getOrgId(), "twilio"))} pdfPerime={pdfPerime(quote)} numero={quote.numero} total={Number(quote.total)} />
        )}
      </div>
      {quote.status === "BROUILLON" && !quote.brouillonAnnuleLe && (
        <div className="mb-4">
          <BrouillonActions
            id={quote.id}
            numero={quote.numero}
            refusRegeneration={refusRegen}
          />
        </div>
      )}

      {/* Ouvertures du lien de signature par le client (lib/soumission-vues.ts) — l'équipe connectée ne compte pas. */}
      {(vues.nombre > 0 || quote.status !== "BROUILLON") && (
        <div className="mb-4 rounded-lg border px-4 py-3 text-sm" data-vues-soumission>
          {vues.nombre > 0 ? (
            <>
              <p className="font-medium">👁 Ouverte par le client {vues.nombre} fois</p>
              <p className="text-muted-foreground">
                {vues.nombre > 1 && vues.premiere ? `1re fois ${formatDateTime(vues.premiere)} · ` : ""}
                dernière fois {formatDateTime(vues.derniere)}
                {vues.vues[0]?.appareil ? ` (${vues.vues[0].appareil})` : ""}
              </p>
              {vues.nombre > 1 && (
                <details className="mt-1">
                  <summary className="cursor-pointer text-xs text-muted-foreground">Toutes les ouvertures</summary>
                  <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                    {vues.vues.slice(0, 30).map((v, i) => (
                      <li key={i}>{formatDateTime(v.date)}{v.appareil ? ` · ${v.appareil}` : ""}</li>
                    ))}
                  </ul>
                </details>
              )}
            </>
          ) : (
            <p className="text-muted-foreground">👁 Le client n&apos;a pas encore ouvert le lien <span className="text-xs">(ouvertures comptées depuis le 23 novembre 2026)</span></p>
          )}
          {/* L4-13 : l'équipe ouvre la page publique sans fausser le compteur (utile sur un téléphone sans session CRM). */}
          <a href={publicSignUrlApercuEquipe(quote.id)} target="_blank" rel="noreferrer" className="mt-1 inline-block text-sm text-primary underline" data-apercu-equipe>
            Ouvrir comme le client (non compté)
          </a>
        </div>
      )}

      {quote.signedAt && (
        <Card className="mb-6 border-success/40">
          <CardContent className="flex flex-wrap items-center gap-4 pt-6">
            <div className="flex-1">
              <p className="font-medium" data-mode-signature={modeSignature ?? undefined}>✅ Signée {modeSignature === "papier" ? "sur papier" : "en ligne"} par {quote.signedName}</p>
              <p className="text-sm text-muted-foreground">
                {formatDate(quote.signedAt)}
                {quote.signedIp ? ` · IP ${quote.signedIp}` : ""}
                {modeSignature === "papier" && (photoContrat ? (
                  <> · <a href={`/api/files/${photoContrat.id}`} target="_blank" rel="noreferrer" className="text-primary underline">photo du contrat signé</a></>
                ) : " · aucune photo du contrat jointe")}
              </p>
              {Array.isArray(quote.signedOptions) && quote.signedOptions.length > 0 && (
                <ul className="mt-2 space-y-0.5 text-sm">
                  {(quote.signedOptions as { description: string; montant: number }[]).map((o, i) => (
                    <li key={i}>☑ {o.description} — <span className="tabular-nums">{formatCAD(o.montant)}</span> HT</li>
                  ))}
                </ul>
              )}
            </div>
            {quote.signaturePath && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={`/api/files-raw/${quote.signaturePath}`}
                alt={`Signature de ${quote.signedName}`}
                className="h-16 rounded border bg-white px-2"
              />
            )}
          </CardContent>
        </Card>
      )}

      <Tabs defaultValue={ongletInitial}>
        <TabsList className="mb-2 flex-wrap">
          <TabsTrigger value="soumission">Soumission</TabsTrigger>
          {ongletContrat && (
            <TabsTrigger value="contrat" className="gap-1.5">
              Contrat
              {contrat ? (
                <span className={cn("rounded-full px-1.5 text-2xs font-semibold leading-4", contrat.signee ? PASTILLE_STATUT.VALIDE : PASTILLE_STATUT[contrat.statut])}>
                  {contrat.signee ? "Signé" : LIBELLE_STATUT[contrat.statut]}
                </span>
              ) : (
                <span className="rounded-full bg-destructive px-1.5 text-2xs font-semibold leading-4 text-destructive-foreground">Erreur</span>
              )}
            </TabsTrigger>
          )}
          <TabsTrigger value="historique">Historique</TabsTrigger>
        </TabsList>

        <TabsContent value="soumission">
      {dateProposee && (
        <div className="mb-4 rounded-lg border px-4 py-3">
          <DateDebutProposee quoteId={quote.id} valeur={quote.dateDebutProposee ? quote.dateDebutProposee.toISOString().slice(0, 10) : null} />
        </div>
      )}

      <Card>
        <CardContent className="space-y-4 pt-6">
          <div className="flex flex-wrap justify-between gap-4 text-sm">
            <div>
              {quote.project && (
                <p>
                  Projet :{" "}
                  <Link href={`/projets/${quote.project.id}`} className="hover:underline">
                    {quote.project.name}
                  </Link>
                  {projetsDuClient && <> <ChangerProjetDevis quoteId={quote.id} numero={quote.numero} projetActuel={quote.project.name} projets={projetsDuClient} /></>}
                </p>
              )}
              {quote.dateValidite && <p>Valide jusqu&apos;au {formatDate(quote.dateValidite)}</p>}
            </div>
          </div>

          {/* Téléphone : une carte par ligne (la colonne Description du tableau tombait à un mot par ligne). */}
          <ul className="divide-y rounded-md border sm:hidden">
            {quote.lignes.map((l) => (
              <li key={l.id} className="space-y-1.5 p-3 text-sm">
                <p className="whitespace-pre-wrap">{l.description}</p>
                <p className="flex items-baseline justify-between gap-3 text-muted-foreground">
                  <span>
                    {Number(l.quantite)} × {formatCAD(Number(l.prixUnitaire))}
                  </span>
                  <span className="font-medium text-foreground">{formatCAD(Number(l.montant))}</span>
                </p>
              </li>
            ))}
          </ul>
          <div className="hidden sm:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Description</TableHead>
                <TableHead className="text-right">Qté</TableHead>
                <TableHead className="text-right">Prix unitaire</TableHead>
                <TableHead className="text-right">Montant</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {quote.lignes.map((l) => (
                <TableRow key={l.id}>
                  <TableCell>{l.description}</TableCell>
                  <TableCell className="text-right">{Number(l.quantite)}</TableCell>
                  <TableCell className="text-right">{formatCAD(Number(l.prixUnitaire))}</TableCell>
                  <TableCell className="text-right">{formatCAD(Number(l.montant))}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          </div>

          <div className="ml-auto max-w-xs space-y-1 text-sm">
            <Row label="Sous-total" value={Number(quote.sousTotal)} />
            <Row label="TPS (5%)" value={Number(quote.tps)} />
            <Row label="TVQ (9,975%)" value={Number(quote.tvq)} />
            <div className="flex justify-between border-t pt-1 text-base font-semibold">
              <span>Total</span>
              <span>{formatCAD(Number(quote.total))}</span>
            </div>
          </div>

          {(quote.notes || quote.signedAt) && (
            <div className="border-t pt-4 text-sm">
              <p className="mb-1 font-medium">Notes</p>
              {quote.notes && <p className="whitespace-pre-wrap text-muted-foreground">{quote.notes}</p>}
              {quote.signedAt && <NotesDevisSignee quoteId={quote.id} notes={quote.notes} />}
            </div>
          )}

          {quote.signedAt ? (
            <p className="border-t pt-4 text-xs text-muted-foreground" data-pdf-fige>
              PDF de la soumission figé à la signature{quote.pdfSigneSha256 ? ` (empreinte SHA-256 ${quote.pdfSigneSha256.slice(0, 16)}…)` : ""} : il ne se remplace plus.
            </p>
          ) : (
            <div className="border-t pt-4">
              <QuotePdfUpload quoteId={quote.id} currentPdfPath={quote.pdfCustomPath ?? null} />
            </div>
          )}
        </CardContent>
      </Card>
        </TabsContent>

        {ongletContrat && (
          <TabsContent value="contrat">
            {contrat ? (
              <OngletContrat etat={contrat} />
            ) : (
              <p role="alert" className="rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-sm">
                Le contrat de cette soumission n&apos;a pas pu être chargé. L&apos;erreur est journalisée ; réessayez dans un instant.
              </p>
            )}
          </TabsContent>
        )}

        <TabsContent value="historique">
          <Card>
            <CardHeader>
              <CardTitle>Historique</CardTitle>
            </CardHeader>
            <CardContent>
              <AuditTrail entityType="QUOTE" entityId={quote.id} />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function Row({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex justify-between text-muted-foreground">
      <span>{label}</span>
      <span>{formatCAD(value)}</span>
    </div>
  );
}
