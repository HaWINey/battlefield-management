import Link from "next/link";
import { requireRole } from "@/lib/session";
import { leadStageLabel } from "@/lib/labels";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { TableauDonnees } from "@/components/ui/tableau-donnees";
import { BoutonClasserRefusees } from "@/components/soumissions/bouton-classer-refusees";
import { LIBELLE_MOTIF, soumissionsASigner, soumissionsDeLeadsPerdus, type Motif } from "@/lib/soumissions/a-signer";

export const dynamic = "force-dynamic";

const VARIANTE: Record<Motif, "destructive-doux" | "warning-doux" | "info-doux"> = { CHAUDE: "destructive-doux", PAS_OUVERTE: "warning-doux", DECISION: "info-doux" };
const quand = (iso: string | null) => (iso ? new Intl.DateTimeFormat("fr-CA", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "America/Toronto" }).format(new Date(iso)) : "—");

/** Soumission → signature : qui appeler aujourd'hui, d'après les ouvertures du lien et l'âge de la soumission. */
export default async function SoumissionsASignerPage() {
  await requireRole("ADMIN", "OFFICE");
  const [liste, perdus] = await Promise.all([soumissionsASigner(), soumissionsDeLeadsPerdus()]);
  const n = (m: Motif) => liste.filter((s) => s.motif === m).length;
  const enJeu = liste.reduce((t, s) => t + s.total, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Soumissions à signer"
        description="Les soumissions envoyées qui attendent une signature, dans l'ordre où il faut appeler. Une tâche d'appel est créée toute seule ; aucun message de plus n'est envoyé au client."
        stats={[
          { label: "À appeler (ouvertes plusieurs fois)", valeur: n("CHAUDE"), alerte: n("CHAUDE") > 0 },
          { label: "Jamais ouvertes", valeur: n("PAS_OUVERTE") },
          { label: "Décision à obtenir", valeur: n("DECISION") },
          { label: "Montant en attente", valeur: enJeu, format: "cad" },
        ]}
      />

      <TableauDonnees
        data-tableau="a-signer"
        exportCsv="soumissions-a-signer"
        recherche={liste.length > 15}
        vide="Aucune soumission envoyée en attente de signature."
        colonnes={[
          { cle: "lead", titre: "Client" },
          { cle: "motif", titre: "À faire" },
          { cle: "vues", titre: "Ouvertures", type: "nombre" },
          { cle: "derniereVue", titre: "Dernière ouverture" },
          { cle: "jours", titre: "Envoyée il y a", type: "nombre", suffixe: "j" },
          { cle: "total", titre: "Montant", type: "montant", total: "somme" },
          { cle: "relances", titre: "Relances auto", secondaire: true },
          { cle: "numero", titre: "Soumission", secondaire: true },
          { cle: "telephone", titre: "Téléphone", triable: false, csv: false },
        ]}
        lignes={liste.map((s) => ({
          id: s.quoteId,
          href: s.leadId ? `/leads/${s.leadId}` : s.clientId ? `/clients/${s.clientId}?onglet=devis` : `/devis/${s.quoteId}`,
          cellules: {
            lead: { v: s.lead, aff: <><span className="font-medium">{s.lead}</span>{s.sansTache && s.etape && <span className="block text-xs text-muted-foreground">{leadStageLabel[s.etape]} : l&apos;équipe a la main</span>}</> },
            motif: { v: s.motif ? LIBELLE_MOTIF[s.motif] : "En cours", aff: s.motif ? <Badge variant={VARIANTE[s.motif]}>{LIBELLE_MOTIF[s.motif]}</Badge> : <span className="text-muted-foreground">En cours</span> },
            vues: s.vues,
            derniereVue: { v: s.derniereVue, aff: quand(s.derniereVue) },
            jours: s.jours,
            total: s.total,
            relances: { v: s.relancesFaites, aff: <span className="text-xs">{s.relancesFaites} faite{s.relancesFaites > 1 ? "s" : ""}{s.prochaineRelance ? ` · prochaine ${quand(s.prochaineRelance)}` : " · terminées"}</span> },
            numero: { v: s.numero, aff: <Link href={`/devis/${s.quoteId}`} className="hover:underline">{s.numero}</Link> },
            telephone: { v: s.telephone, aff: s.telephone ? <a href={`tel:${s.telephone}`} className="font-medium text-primary hover:underline">Appeler</a> : "—" },
          },
        }))}
      />
      <p className="text-xs text-muted-foreground">
        Ouvertures comptées depuis le 23 novembre 2026. Une soumission ouverte au moins 2 fois cette semaine = le client y pense : c&apos;est le meilleur moment pour appeler. Montants affichés ici seulement, jamais dans un texto ou un courriel.
      </p>

      {perdus.length > 0 && (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
            <CardTitle className="text-base">Ménage : {perdus.length} vieille{perdus.length > 1 ? "s" : ""} soumission{perdus.length > 1 ? "s" : ""} encore « envoyée{perdus.length > 1 ? "s" : ""} » d&apos;un lead perdu</CardTitle>
            <BoutonClasserRefusees nombre={perdus.length} />
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              {perdus.slice(0, 12).map((q, i) => (<span key={q.id}>{i > 0 && ", "}<Link href={`/devis/${q.id}`} className="hover:underline">{q.numero}</Link></span>))}
              {perdus.length > 12 && ` et ${perdus.length - 12} autres`}. Elles faussent le taux de signature ; les classer « refusées » ne change rien pour les clients.
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
