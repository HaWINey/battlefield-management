import { requireRole } from "@/lib/session";
import { prismaOrg } from "@/lib/organisation/db";
import { formatDateTime } from "@/lib/utils";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { SIGNAUX_PERMIS } from "@/lib/scrapers/permis-quebec";
import { dernierImportPermis } from "@/lib/actions/permis";
import { listerPermis, STATUTS_PERMIS, type FiltresPermis } from "@/lib/permis-liste";
import { PermisTable, type LignePermis } from "./permis-table";
import { ImporterButton } from "./importer-button";
import { ListeCherchable } from "@/components/ui/liste-cherchable";

export const dynamic = "force-dynamic";

/**
 * Prospection par PERMIS : permis délivrés à la Ville de Québec (données ouvertes) qui signalent
 * des travaux où Exemple peut intervenir. Aucune donnée personnelle (adresse seulement).
 */
export default async function PermisPage({ searchParams }: { searchParams?: FiltresPermis }) {
  await requireRole("ADMIN");
  const f = searchParams ?? {};
  const [rows, dernier, arrondissements, total] = await Promise.all([
    listerPermis(f),
    dernierImportPermis(),
    (await prismaOrg()).db.permisSignal.findMany({ distinct: ["arrondissement"], select: { arrondissement: true }, where: { arrondissement: { not: null } } }),
    (await prismaOrg()).db.permisSignal.count(),
  ]);
  const lignes: LignePermis[] = rows.map((p) => ({
    id: p.id, numero: p.numero, date: p.dateDelivrance.toISOString().slice(0, 10), adresse: p.adresse, codePostal: p.codePostal,
    arrondissement: p.arrondissement, raison: p.raison, signal: p.signal, statut: p.statut, leadId: p.leadId,
    lat: p.latitude, lng: p.longitude, notes: p.notes,
  }));
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => !!v) as [string, string][]).toString();

  return (
    <div className="space-y-4">
      <PageHeader
        title="Permis — Ville de Québec"
        description="Permis délivrés (données ouvertes de la Ville) qui annoncent des travaux pour Exemple : piscine creusée, maison neuve, garage, galerie… Adresse seulement — aucun nom ni téléphone."
      >
        <ImporterButton />
      </PageHeader>

      <Card>
        <CardContent className="flex flex-wrap items-center gap-x-6 gap-y-1 py-3 text-xs text-muted-foreground">
          <span>{total.toLocaleString("fr-CA")} permis retenus en tout</span>
          {dernier ? (
            <span data-dernier-import>
              Dernier import : {formatDateTime(dernier.at)}
              {dernier.erreur ? <b className="text-destructive"> — échec : {dernier.erreur}</b> : ` — ${dernier.lues.toLocaleString("fr-CA")} lus, ${dernier.nouveaux} nouveaux`}
            </span>
          ) : <span>Jamais importé — import automatique chaque jour après 4 h.</span>}
          <span>Source : Ville de Québec, « Permis délivrés », CC-BY 4.0 (mis à jour chaque semaine).</span>
        </CardContent>
      </Card>

      <form className="flex flex-wrap items-end gap-2 text-sm" method="get">
        <label className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">Signal</span>
          <select name="signal" defaultValue={f.signal ?? ""} className="h-9 rounded-md border bg-background px-2">
            <option value="">Tous</option>
            {SIGNAUX_PERMIS.map((s) => <option key={s.cle} value={s.cle}>{s.libelle}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">Statut</span>
          <select name="statut" defaultValue={f.statut ?? ""} className="h-9 rounded-md border bg-background px-2">
            <option value="">Tous sauf ignorés</option>
            {STATUTS_PERMIS.map((s) => <option key={s.cle} value={s.cle}>{s.libelle}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">Arrondissement</span>
          <ListeCherchable className="w-56" name="arrondissement" defaultValue={f.arrondissement ?? ""} vide="Tous" options={arrondissements.map((a) => a.arrondissement!).sort().map((a) => ({ valeur: a, libelle: a }))} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">Délivrés depuis</span>
          <select name="jours" defaultValue={f.jours ?? "90"} className="h-9 rounded-md border bg-background px-2">
            {[["30", "30 jours"], ["90", "3 mois"], ["180", "6 mois"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <button type="submit" className="h-9 rounded-full border px-4 font-medium hover:bg-muted">Filtrer</button>
        <a href={`/api/permis/export${qs ? `?${qs}` : ""}`} className="ml-auto h-9 rounded-full border px-4 font-medium leading-9 hover:bg-muted" data-export>
          Exporter pour publipostage (CSV)
        </a>
      </form>

      <PermisTable lignes={lignes} />
      <p className="text-xs text-muted-foreground">
        Prospection par l&apos;adresse : lettre « À l&apos;occupant » (Postes Canada), accroche-porte ou visite. Ne cherchez pas le nom du propriétaire
        pour le démarcher (Loi 25). « Créer un prospect » ajoute l&apos;adresse au pipeline ; nom et téléphone s&apos;ajoutent quand la personne vous répond.
      </p>
    </div>
  );
}
