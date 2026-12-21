import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { prismaOrg } from "@/lib/organisation/db";
import { requireRole } from "@/lib/session";
import { Button } from "@/components/ui/button";
import { typeDepuisTexte } from "@/lib/estimate/type-depuis-texte";
import { creerEstimation } from "../actions";
import { ListeCherchable } from "@/components/ui/liste-cherchable";
import { detailsEnTexte, detailsPourAffichage } from "@/lib/leads/details";

export const dynamic = "force-dynamic";
const champ = "h-10 rounded-md border border-input bg-background px-3 text-sm";

/**
 * Point d'entrée « Soumission » (fiche lead, page Clients) : nouvelle estimation V2 rattachée au lead, type deviné
 * depuis sa demande. Dans l'estimation, « Proposer avec l'IA » part de la demande du lead.
 */
export default async function NouvelleEstimationPage({ searchParams }: { searchParams: { leadId?: string; clientId?: string; planche?: string } }) {
  await requireRole("ADMIN", "OFFICE");
  const db = (await prismaOrg()).db;
  // Depuis la fiche d'un client : son lead encore OUVERT le plus récent est proposé d'office (relances, conversation).
  // Un lead déjà gagné, en chantier, fini ou perdu n'est pas repris : c'est un autre projet, la soumission reste
  // rattachée au client (qui fournit les coordonnées) et sa signature ouvrira son propre projet.
  const client = searchParams.clientId ? await db.client.findUnique({ where: { id: searchParams.clientId }, select: { id: true, name: true } }) : null;
  const leadId = searchParams.leadId
    ?? (client ? (await db.lead.findFirst({ where: { clientId: client.id, archivedAt: null, stage: { notIn: ["GAGNE", "EN_COURS", "FINI", "PERDU"] } }, orderBy: { updatedAt: "desc" }, select: { id: true } }))?.id : undefined);
  const [lead, leads] = await Promise.all([
    leadId ? db.lead.findUnique({ where: { id: leadId }, select: { id: true, title: true, description: true, source: true, qualificationData: true, city: true, address: true, postalCode: true, details: true } }) : Promise.resolve(null),
    (await prismaOrg()).db.lead.findMany({ where: { archivedAt: null }, orderBy: { updatedAt: "desc" }, take: 300, select: { id: true, title: true } }),
  ]);
  // Depuis une planche de matériaux : ses matériaux et ses rendus seront repris (lot 3 du parcours matériaux).
  const planche = searchParams.planche ? await db.plancheMateriaux.findUnique({ where: { id: searchParams.planche }, select: { id: true, nom: true, piece: true, style: true } }) : null;
  const type = planche ? (planche.piece === "GARAGE" || planche.piece === "AUTRE" ? typeDepuisTexte(`${lead?.title ?? ""} ${lead?.description ?? ""}`) : "RENOVATION_INTERIEURE") : typeDepuisTexte(`${lead?.title ?? ""} ${lead?.description ?? ""}`);
  const liste = lead && !leads.some((l) => l.id === lead.id) ? [{ id: lead.id, title: lead.title }, ...leads] : leads;
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <Link href={client ? `/clients/${client.id}?onglet=devis` : lead ? `/leads/${lead.id}?onglet=devis` : "/clients?tab=estimations"} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" /> {client ? client.name : lead ? lead.title : "Estimations"}</Link>
      <h1 className="text-2xl font-bold tracking-tight">Nouvelle soumission</h1>
      <p className="text-sm text-muted-foreground">
        Le nouvel estimateur : mesures × recettes × taux × vrais prix des fournisseurs. Une fois créée, « Proposer avec l&apos;IA » remplit les travaux à partir de la demande du client.
      </p>
      <form action={creerEstimation} className="space-y-3 rounded-lg border bg-card p-4">
        {client && <input type="hidden" name="clientId" value={client.id} />}
        {planche && <input type="hidden" name="plancheId" value={planche.id} />}
        {planche && <p className="rounded bg-primary/5 p-2 text-sm">Matériaux et rendus repris de la planche <strong>{planche.nom}</strong>{planche.style ? ` (${planche.style})` : ""}.</p>}
        {client && <p className="text-sm">Client : <strong>{client.name}</strong></p>}
        <label className="flex flex-col gap-1 text-sm">Client / lead
          <ListeCherchable name="leadId" defaultValue={lead?.id ?? ""} vide="— aucun pour l&apos;instant —" options={liste.map((l) => ({ valeur: l.id, libelle: l.title }))} />
        </label>
        <label className="flex flex-col gap-1 text-sm">Titre
          <input name="titre" className={champ} defaultValue={lead || client ? `${lead?.title ?? client?.name} — ${planche ? planche.nom.toLowerCase() : type === "EXTERIEUR" ? "aménagement extérieur" : "rénovation"}` : ""} placeholder="Ex. Patio arrière — Tremblay" required />
        </label>
        <label className="flex flex-col gap-1 text-sm">Type de travaux
          <select name="typeSoumission" className={champ} defaultValue={type}>
            <option value="EXTERIEUR">Extérieur (aménagement, pavé, terrassement)</option>
            <option value="RENOVATION_INTERIEURE">Rénovation intérieure (cuisine, salle de bain…)</option>
          </select>
        </label>
        {lead?.description && <p className="whitespace-pre-line rounded bg-muted/50 p-2 text-xs text-muted-foreground">Demande : {(detailsEnTexte(detailsPourAffichage(lead)) ?? lead.description).slice(0, 400)}</p>}
        <Button type="submit" className="w-full">Créer l&apos;estimation</Button>
      </form>
    </div>
  );
}
