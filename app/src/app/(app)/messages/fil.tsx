import Link from "next/link";
import { ArrowLeft, Bot, ExternalLink, User } from "lucide-react";
import { prismaOrg } from "@/lib/organisation/db";
import { sansRenvoisImages } from "@/lib/conversations/images-courriel";
import { envoisPlanifies } from "@/lib/conversations/envoi-lead";
import { CANAL_TRAITE_LEAD, estARepondre, estDesabonne } from "@/lib/messages/boite-logique";
import { cn, formatDateTime } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { EtatVide } from "@/components/ui/etat-vide";
import { PastilleType } from "@/components/leads/pastille-type";
import { ConversationBox } from "../conversations/[id]/conversation-box";
import { BoutonTraite } from "./bouton-traite";
import { DefilementBas } from "./defilement-bas";

/** Derniers messages montrés dans le fil (la fiche du lead a tout l'historique). */
const DERNIERS = 60;

/**
 * Fil d'un lead dans /messages (colonne de droite ; plein écran au téléphone) : messages, le plus récent en bas, puis la
 * boîte de réponse existante de la conversation (envoi gardé : désabonnement, prix, heures ; refus affiché en clair).
 */
export async function Fil({ leadId, retour, nomIa, libelleIa }: { leadId: string; retour: string; nomIa: string; libelleIa: string }) {
  const { db, orgId } = await prismaOrg();
  const lead = await db.lead.findFirst({
    where: { id: leadId },
    select: {
      id: true, title: true, phone: true, optOut: true, engagementStatus: true, archivedAt: true,
      categorieTravaux: { select: { libelle: true, couleur: true, icone: true } },
      contacts: { select: { email: true, isPrimary: true }, orderBy: { ordre: "asc" } },
    },
  });
  if (!lead) {
    return <EtatVide cadre titre="Conversation introuvable" phrase="Ce lead n'existe plus ou appartient à une autre entreprise." action={{ libelle: "← Messages", href: retour }} />;
  }
  const [recents, brouillon, traite, planifies] = await Promise.all([
    db.leadMessage.findMany({
      where: { leadId },
      orderBy: { createdAt: "desc" },
      take: DERNIERS,
      select: { id: true, channel: true, direction: true, body: true, aiGenerated: true, createdAt: true },
    }),
    db.todo.findFirst({ where: { leadId, titre: { startsWith: "✍️" }, statut: { not: "FAIT" } }, orderBy: { createdAt: "desc" }, select: { description: true } }),
    db.messageTraite.findFirst({ where: { organizationId: orgId, canal: CANAL_TRAITE_LEAD, refId: leadId }, select: { traiteLe: true } }),
    envoisPlanifies(leadId),
  ]);
  const messages = recents.reverse();
  const dernier = messages[messages.length - 1];
  const desabonne = estDesabonne(lead);
  const aRepondre = !!dernier && estARepondre({
    dernierSens: dernier.direction, dernierLe: dernier.createdAt, traiteLe: traite?.traiteLe ?? null,
    archive: !!lead.archivedAt, desabonne,
  });
  // Comme la fiche du lead : le courriel part au contact principal.
  const principal = lead.contacts.find((c) => c.isPrimary);

  return (
    <Card className="flex min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b p-3">
        <Link href={retour} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground lg:hidden">
          <ArrowLeft className="h-4 w-4" /> Messages
        </Link>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-1.5 font-medium">
            {lead.title}
            <PastilleType categorie={lead.categorieTravaux} />
          </p>
          {lead.engagementStatus === "HANDOFF" && <p className="text-xs text-warning">Passé à l&apos;humain : {nomIa} ne répond plus.</p>}
          {desabonne && <p className="text-xs text-destructive">Désabonné : aucun texto ne partira.</p>}
          {lead.archivedAt && <p className="text-xs text-muted-foreground">Lead archivé.</p>}
        </div>
        {aRepondre && <BoutonTraite leadId={lead.id} apres={retour} />}
        <Button asChild size="sm" variant="ghost">
          <Link href={`/leads/${lead.id}`}><ExternalLink className="h-4 w-4" /> Ouvrir la fiche</Link>
        </Button>
      </div>

      <DefilementBas cle={dernier?.id ?? "vide"} className="max-h-[60vh] min-h-[200px] space-y-3 overflow-y-auto p-3">
        {messages.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Aucun message pour l&apos;instant.</p>
        ) : (
          messages.map((m) => {
            const entrant = m.direction === "INBOUND";
            return (
              <div key={m.id} className={cn("flex", entrant ? "justify-start" : "justify-end")}>
                <div className={cn("max-w-[85%] rounded-2xl px-3 py-2 text-sm", entrant ? "bg-muted" : "bg-primary text-primary-foreground")}>
                  <div className="mb-0.5 flex items-center gap-1 text-xs opacity-70">
                    {entrant ? <User className="h-3 w-3" /> : <Bot className="h-3 w-3" />}
                    {entrant ? "Client" : m.aiGenerated ? libelleIa : "Toi"} · {m.channel === "EMAIL" ? "Courriel" : "Texto"} · {formatDateTime(m.createdAt)}
                  </div>
                  <p className="whitespace-pre-wrap break-words">{sansRenvoisImages(m.body)}</p>
                </div>
              </div>
            );
          })
        )}
      </DefilementBas>

      <CardContent className="border-t pt-3">
        <ConversationBox
          key={lead.id}
          leadId={lead.id}
          initialDraft={brouillon?.description ?? ""}
          hasPhone={!!lead.phone}
          hasEmail={!!principal?.email}
          leadEmail={principal?.email ?? undefined}
          planifies={planifies}
        />
      </CardContent>
    </Card>
  );
}
