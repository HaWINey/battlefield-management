import Link from "next/link";
import { requireRole } from "@/lib/session";
import { prismaOrg } from "@/lib/organisation/db";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { TableauDonnees } from "@/components/ui/tableau-donnees";
import { EtatVide } from "@/components/ui/etat-vide";
import { LifeBuoy, ShieldCheck } from "lucide-react";
import { NouvelleDemandeService } from "@/components/service/nouvelle-demande";
import { LIBELLE_GARANTIE, LIBELLE_SOURCE, LIBELLE_STATUT_SERVICE, listerDemandes } from "@/lib/service/service";
import { garantiesQuiExpirent } from "@/lib/service/rappels";

export const dynamic = "force-dynamic";

const VARIANTE_STATUT = { NOUVELLE: "warning-doux", PLANIFIEE: "info-doux", RESOLUE: "success-doux", REFUSEE: "muted" } as const;
const VARIANTE_GARANTIE: Record<string, "success-doux" | "destructive-doux" | "muted"> = { SOUS_GARANTIE: "success-doux", HORS_GARANTIE: "destructive-doux", A_EVALUER: "muted" };

/** Après-vente : demandes de service des clients et garanties qui arrivent à échéance. */
export default async function ServicePage({ searchParams }: { searchParams: { statut?: string } }) {
  await requireRole("ADMIN", "OFFICE");
  const { db } = await prismaOrg();
  const vue = searchParams.statut === "toutes" ? "toutes" : "ouvertes";
  const [demandes, expirent, clients, projets] = await Promise.all([
    listerDemandes(vue === "ouvertes" ? { ouvertes: true } : {}),
    garantiesQuiExpirent(60),
    db.client.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" }, take: 3000 }),
    db.project.findMany({ select: { id: true, name: true, clientId: true }, orderBy: { createdAt: "desc" }, take: 3000 }),
  ]);
  const toutes = vue === "ouvertes" ? await db.demandeService.groupBy({ by: ["statut"], _count: true }) : null;
  const compte = (s: string) => (toutes ? toutes.find((t) => t.statut === s)?._count ?? 0 : demandes.filter((d) => d.statut === s).length);
  const lienVue = (v: string) => (v === "toutes" ? "/service?statut=toutes" : "/service");

  return (
    <div className="space-y-6">
      <PageHeader
        title="Service après-vente"
        description="Appels de service des clients après les travaux, avec leur garantie vérifiée automatiquement."
        stats={[
          { label: "Nouvelles", valeur: compte("NOUVELLE"), alerte: compte("NOUVELLE") > 0 },
          { label: "Visites planifiées", valeur: compte("PLANIFIEE") },
          { label: "Résolues", valeur: compte("RESOLUE"), href: "/service?statut=toutes" },
          { label: "Garanties qui expirent (60 j)", valeur: expirent.length },
        ]}
      >
        <NouvelleDemandeService clients={clients} projets={projets} variante="default" libelle="Nouvelle demande" />
      </PageHeader>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-base font-semibold">Demandes</h2>
          <div className="ml-auto flex gap-1 text-sm">
            {(["ouvertes", "toutes"] as const).map((v) => (
              <Link key={v} href={lienVue(v)} className={`rounded-md px-2.5 py-1 ${vue === v ? "bg-secondary font-medium" : "text-muted-foreground hover:text-foreground"}`}>
                {v === "ouvertes" ? "Ouvertes" : "Toutes"}
              </Link>
            ))}
          </div>
        </div>
        <TableauDonnees
          data-tableau="service"
          recherche={demandes.length > 15}
          exportCsv="demandes-service"
          vide={
            <EtatVide
              icone={<LifeBuoy />}
              titre={vue === "ouvertes" ? "Aucune demande ouverte" : "Aucune demande de service pour le moment"}
              phrase="Une demande se crée ici ou depuis la fiche d'un client ou d'un projet ; la garantie est vérifiée toute seule."
              action={<NouvelleDemandeService clients={clients} projets={projets} variante="default" libelle="Nouvelle demande" />}
              secondaire={vue === "ouvertes" ? { libelle: "Voir toutes les demandes", href: lienVue("toutes") } : undefined}
            />
          }
          colonnes={[
            { cle: "numero", titre: "Demande" },
            { cle: "client", titre: "Client" },
            { cle: "statut", titre: "Statut" },
            { cle: "garantie", titre: "Garantie" },
            { cle: "visite", titre: "Visite", type: "dateHeure" },
            { cle: "projet", titre: "Projet", secondaire: true },
            { cle: "source", titre: "Reçue par", secondaire: true },
            { cle: "creee", titre: "Reçue le", type: "date", secondaire: true },
          ]}
          lignes={demandes.map((d) => ({
            id: d.id,
            href: `/service/${d.id}`,
            ton: d.statut === "REFUSEE" ? "attenue" : undefined,
            cellules: {
              numero: { v: `${d.numero} ${d.titre}`, aff: <><span className="font-medium">{d.numero}</span><span className="block text-xs text-muted-foreground">{d.titre}</span></> },
              client: { v: d.client.name, aff: <Link href={`/clients/${d.client.id}`} className="hover:underline">{d.client.name}</Link> },
              statut: { v: LIBELLE_STATUT_SERVICE[d.statut], aff: <Badge variant={VARIANTE_STATUT[d.statut]}>{LIBELLE_STATUT_SERVICE[d.statut]}</Badge> },
              garantie: { v: LIBELLE_GARANTIE[d.garantie] ?? d.garantie, aff: <Badge variant={VARIANTE_GARANTIE[d.garantie] ?? "muted"}>{LIBELLE_GARANTIE[d.garantie] ?? d.garantie}</Badge> },
              visite: d.visiteLe?.toISOString() ?? null,
              projet: d.project?.name ?? null,
              source: LIBELLE_SOURCE[d.source] ?? d.source,
              creee: d.createdAt.toISOString(),
            },
          }))}
        />
      </section>

      <section className="space-y-3">
        <div>
          <h2 className="text-base font-semibold">Garanties qui expirent dans les 60 prochains jours</h2>
          <p className="text-sm text-muted-foreground">Pour savoir d'avance si un appel de service sera couvert. Rien n'est envoyé ni planifié automatiquement.</p>
        </div>
        <TableauDonnees
          data-tableau="garanties-expirent"
          exportCsv="garanties-qui-expirent"
          vide={<EtatVide icone={<ShieldCheck />} titre="Aucune garantie n'expire dans les 60 prochains jours" phrase="Rien à prévoir de ce côté pour l'instant." />}
          triInitial={{ cle: "jours", sens: "asc" }}
          colonnes={[
            { cle: "client", titre: "Client" },
            { cle: "ligne", titre: "Travaux garantis" },
            { cle: "expiration", titre: "Expire le", type: "date" },
            { cle: "jours", titre: "Jours restants", type: "nombre" },
            { cle: "soumission", titre: "Soumission", secondaire: true },
            { cle: "telephone", titre: "Téléphone", secondaire: true },
          ]}
          lignes={expirent.map((g, i) => ({
            id: `${g.quoteId}-${i}`,
            ton: g.joursRestants <= 14 ? "warning" : undefined,
            cellules: {
              client: { v: g.client, aff: g.clientId ? <Link href={`/clients/${g.clientId}`} className="font-medium hover:underline">{g.client}</Link> : g.client },
              ligne: g.ligne,
              expiration: g.expiration,
              jours: g.joursRestants,
              soumission: { v: g.numero, aff: <Link href={`/devis/${g.quoteId}`} className="hover:underline">{g.numero}</Link> },
              telephone: { v: g.telephone, aff: g.telephone ? <a href={`tel:${g.telephone}`} className="text-primary hover:underline">{g.telephone}</a> : "—" },
            },
          }))}
        />
      </section>
    </div>
  );
}
