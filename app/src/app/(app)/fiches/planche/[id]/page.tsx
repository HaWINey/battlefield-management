import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { requireRole } from "@/lib/session";
import { prismaOrg } from "@/lib/organisation/db";
import { PageHeader } from "@/components/page-header";
import { ConfirmDeleteButton } from "@/components/confirm-delete-button";
import { libelleTypePiece } from "@/lib/fiches/types";
import { elementsDePiece, libelleAvis, normaliserElements } from "@/lib/materiaux/elements";
import { supprimerPlanche } from "../../planches-actions";
import { EditeurPlanche } from "./editeur-planche";
import { AvisPlanche } from "./avis-planche";
import { formatDateTime } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function PlanchePage({ params }: { params: { id: string } }) {
  await requireRole("ADMIN", "OFFICE");
  const { db } = await prismaOrg();
  const p = await db.plancheMateriaux.findUnique({
    where: { id: params.id },
    include: { lead: { select: { id: true, title: true } }, client: { select: { id: true, name: true } } },
  });
  if (!p) notFound();
  const defs = elementsDePiece(p.piece);
  const categories = [...new Set(defs.flatMap((d) => (d.categorie ? [d.categorie] : [])))];
  const [materiaux, fiches, docs] = await Promise.all([
    db.material.findMany({ where: { actif: true, categorie: { in: categories } }, orderBy: { nom: "asc" }, select: { code: true, nom: true, categorie: true } }),
    db.fichePiece.findMany({
      where: { OR: [...(p.leadId ? [{ leadId: p.leadId }] : []), ...(p.clientId ? [{ clientId: p.clientId }] : [])] },
      orderBy: { updatedAt: "desc" },
      select: { id: true, nom: true, type: true },
    }),
    db.document.findMany({ where: { id: { in: p.renduIds } }, select: { id: true, nom: true } }),
  ]);
  const rendus = p.renduIds.flatMap((rid) => docs.filter((d) => d.id === rid));
  const retour = p.lead ? { href: `/leads/${p.lead.id}?onglet=materiaux`, label: p.lead.title } : p.client ? { href: `/clients/${p.client.id}?onglet=materiaux`, label: p.client.name } : { href: "/clients", label: "Clients" };
  const suite = `?planche=${p.id}&retour=${encodeURIComponent(`/fiches/planche/${p.id}`)}`;
  const rendu = p.lead ? `/leads/${p.lead.id}/rendu${suite}` : p.client ? `/clients/${p.client.id}/rendu${suite}` : null;

  return (
    <div className="space-y-4">
      <Link href={retour.href} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> {retour.label}
      </Link>
      <PageHeader
        title={`${p.nom} — choix des matériaux`}
        description={[libelleTypePiece(p.piece), p.lead && `Lead : ${p.lead.title}`, p.client && `Client : ${p.client.name}`, libelleAvis(p.avisStatut)].filter(Boolean).join(" · ")}
      >
        <Link href={`/estimations/nouvelle?${p.lead ? `leadId=${p.lead.id}` : `clientId=${p.client?.id ?? ""}`}&planche=${p.id}`}>
          <Button size="sm"><FileText className="h-4 w-4" /> Créer la soumission</Button>
        </Link>
        <ConfirmDeleteButton
          action={supprimerPlanche.bind(null, p.id)}
          redirectTo={retour.href}
          label="Supprimer la planche"
          description="La planche et ses choix seront supprimés. Les rendus IA déjà faits restent dans le dossier."
        />
      </PageHeader>
      <AvisPlanche
        id={p.id}
        rendus={rendus}
        lienRendu={rendu}
        avis={{ statut: p.avisStatut, libelle: libelleAvis(p.avisStatut), commentaire: p.avisCommentaire, envoyeLe: p.avisEnvoyeAt ? formatDateTime(p.avisEnvoyeAt) : null, reponduLe: p.avisReponduAt ? formatDateTime(p.avisReponduAt) : null }}
      />
      <EditeurPlanche
        id={p.id}
        piece={p.piece}
        lienRendu={rendu}
        initiale={{ nom: p.nom, style: p.style ?? "", gamme: p.gamme, notes: p.notes ?? "", ficheId: p.ficheId ?? "", elements: normaliserElements(p.piece, p.elements) }}
        materiaux={materiaux}
        fiches={fiches.map((f) => ({ id: f.id, nom: `${f.nom} · ${libelleTypePiece(f.type)}` }))}
      />
    </div>
  );
}
