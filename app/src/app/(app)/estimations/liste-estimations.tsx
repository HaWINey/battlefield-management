import Link from "next/link";
import { Calculator, Lock, PencilLine, TrendingUp } from "lucide-react";
import { prismaOrg } from "@/lib/organisation/db";
import { Button } from "@/components/ui/button";
import { TableauDonnees } from "@/components/ui/tableau-donnees";
import { formatCAD } from "@/lib/utils";
import { creerEstimation } from "./actions";
import { chargerAlertesPrix } from "@/lib/estimate/alertes-prix-serveur";
import { ListeCherchable } from "@/components/ui/liste-cherchable";
import { hasFeature } from "@/lib/acces/droits";
import { etatFonction } from "@/lib/acces/garde";
import { getOrgId } from "@/lib/organisation/contexte";
import { aDesDonneesHistorique } from "@/lib/historique/revision-donnees";
import { prixEstimation, STATUT_ESTIMATION, TYPE_ESTIMATION } from "@/lib/estimate/dossier";
import { MESSAGE_FONCTION_NON_INCLUSE } from "@/lib/acces/fonctions";

const champ = "h-10 rounded-md border border-input bg-background px-3 text-sm";

function Tuile({ label, valeur, icone, alerte }: { label: string; valeur: number; icone: React.ReactNode; alerte?: boolean }) {
  return (
    <div className={`flex items-center gap-3 rounded-lg border bg-card p-3 ${alerte ? "border-destructive/50" : ""}`}>
      <span className="text-muted-foreground [&>svg]:h-5 [&>svg]:w-5">{icone}</span>
      <span><span className="block text-xl font-semibold tabular-nums">{valeur}</span><span className="text-xs text-muted-foreground">{label}</span></span>
    </div>
  );
}

/**
 * Onglet « Estimations » de la section Clients (ancienne page /estimations, builder de soumission —
 * docs/plan/12-builder-soumission.md). Chargé en différé (Suspense) : les autres onglets ne l'attendent pas.
 * Garde de la fonction « estimateur_v2 » reproduite ici (la page /estimations avait son layout gardé).
 */
export async function ListeEstimations() {
  const etat = await etatFonction("estimateur_v2");
  if (etat === "refuse") return <p className="py-12 text-center text-sm text-muted-foreground">{MESSAGE_FONCTION_NON_INCLUSE} (Estimateur).</p>;
  const db = (await prismaOrg()).db;
  const [estimations, leads, alertes, historique] = await Promise.all([
    db.estimate.findMany({ orderBy: { updatedAt: "desc" }, take: 200 }),
    db.lead.findMany({ where: { archivedAt: null }, orderBy: { updatedAt: "desc" }, take: 300, select: { id: true, title: true } }),
    chargerAlertesPrix().catch(() => ({ hausses: [], specials: [] })),
    // Import de l'historique : lien si la fonction est active, ou retirée mais avec des données (lecture seule).
    getOrgId().then(async (o) => (await hasFeature(o, "import_historique")) || aDesDonneesHistorique(o)).catch(() => false),
  ]);
  // Dossier de chaque estimation (lien vers la fiche) : leads et clients référencés.
  const idsLeads = [...new Set(estimations.map((e) => e.leadId).filter((x): x is string => !!x))];
  const idsClients = [...new Set(estimations.map((e) => e.clientId).filter((x): x is string => !!x))];
  const [leadsDossier, clientsDossier] = await Promise.all([
    idsLeads.length ? db.lead.findMany({ where: { id: { in: idsLeads } }, select: { id: true, title: true } }) : Promise.resolve([]),
    idsClients.length ? db.client.findMany({ where: { id: { in: idsClients } }, select: { id: true, name: true } }) : Promise.resolve([]),
  ]);
  const nomLead = new Map(leadsDossier.map((l) => [l.id, l.title]));
  const nomClient = new Map(clientsDossier.map((c) => [c.id, c.name]));

  return (
    <div className="space-y-4" data-onglet-estimations>
      {etat === "lecture" && (
        <div role="status" className="rounded-md border border-warning-bord bg-warning-doux px-4 py-2 text-sm text-warning">
          {MESSAGE_FONCTION_NON_INCLUSE} (Estimateur) : vos données restent consultables en lecture seule.
        </div>
      )}
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Tuile label="Brouillons" valeur={estimations.filter((e) => e.statut === "BROUILLON").length} icone={<PencilLine />} />
        <Tuile label="Calculées" valeur={estimations.filter((e) => e.statut === "CALCULE").length} icone={<Calculator />} />
        <Tuile label="Verrouillées" valeur={estimations.filter((e) => e.statut === "VERROUILLE").length} icone={<Lock />} />
        <Tuile label="Hausses de prix" valeur={alertes.hausses.length} icone={<TrendingUp />} alerte={alertes.hausses.length > 0} />
      </div>
      <div className="flex flex-wrap gap-2">
        <Link href="/estimations/bibliotheque" className="rounded-md border px-3 py-2 text-sm hover:bg-muted">Bibliothèque et prix</Link>
        {historique && <Link href="/estimations/historique" className="rounded-md border px-3 py-2 text-sm hover:bg-muted">Historique</Link>}
      </div>
      {alertes.hausses.length > 0 && (
        <section className="space-y-1 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm" data-alertes-hausses>
          <p className="font-semibold text-destructive">Hausses de prix touchant des soumissions non signées (R54)</p>
          <p className="text-xs text-muted-foreground">Le prix chez le même fournisseur a monté de plus de 5 % depuis l&apos;envoi : à réviser avant la signature (Nouvelle version).</p>
          <ul className="text-xs">
            {alertes.hausses.map((h) => (
              <li key={`${h.estimateId}:${h.materialId}`}>
                <Link href={`/estimations/${h.estimateId}`} className="font-medium hover:underline">{h.quoteNumero ?? h.titre}</Link> · {h.nom} ({h.fournisseur}) : {formatCAD(h.avant)} → <strong>{formatCAD(h.maintenant)}</strong> (+{h.pct} %) · impact ≈ {formatCAD(h.impact)} au coûtant
              </li>
            ))}
          </ul>
        </section>
      )}
      {alertes.specials.length > 0 && (
        <section className="space-y-1 rounded-lg border border-success-bord bg-success-doux p-3 text-sm" data-alertes-specials>
          <p className="font-semibold text-success">En spécial pour des projets signés : acheter d&apos;avance?</p>
          <ul className="text-xs">
            {alertes.specials.map((s) => (
              <li key={`${s.estimateId}:${s.materialId}:${s.fournisseur}`}>
                <Link href={`/estimations/${s.estimateId}`} className="font-medium hover:underline">{s.titre}</Link> · {s.nom} chez {s.fournisseur} : <strong>{formatCAD(s.prix)}</strong>{s.prixRegulier ? ` (régulier ${formatCAD(s.prixRegulier)})` : ""} / {s.unite} · besoin ≈ {s.quantite} {s.unite}
                {s.url && <> · <a href={s.url} target="_blank" rel="noreferrer" className="underline">voir</a></>}
              </li>
            ))}
          </ul>
        </section>
      )}
      {etat === "permis" && (
        <form action={creerEstimation} className="flex flex-wrap gap-2 rounded-lg border bg-card p-3">
          <input name="titre" placeholder="Titre (ex. Patio arrière — Tremblay)" className={`${champ} min-w-[16rem] flex-1`} required />
          <select name="typeSoumission" className={champ} defaultValue="EXTERIEUR">
            <option value="EXTERIEUR">Extérieur (aménagement, pavé)</option>
            <option value="RENOVATION_INTERIEURE">Rénovation intérieure</option>
          </select>
          <ListeCherchable name="leadId" className="w-full max-w-[16rem]" defaultValue="" vide="Lead (facultatif)" options={leads.map((l) => ({ valeur: l.id, libelle: l.title }))} />
          <Button type="submit">Nouvelle estimation</Button>
        </form>
      )}
      <TableauDonnees
        data-tableau="estimations"
        exportCsv="estimations"
        recherche
        vide={<>Aucune estimation. Créez-en une ci-dessus, ou depuis la fiche d&apos;un client.</>}
        colonnes={[
          { cle: "titre", titre: "Titre" },
          { cle: "dossier", titre: "Dossier", secondaire: true },
          { cle: "type", titre: "Type", secondaire: true },
          { cle: "statut", titre: "Statut" },
          { cle: "prix", titre: "Prix (avant taxes)", type: "montant" },
          { cle: "modifiee", titre: "Modifiée", type: "date", secondaire: true },
        ]}
        lignes={estimations.map((e) => {
          const prix = prixEstimation(e.resultat);
          const r = e.resultat as { verrouillable?: boolean } | null;
          const dossier = e.leadId && nomLead.has(e.leadId)
            ? { href: `/leads/${e.leadId}?onglet=devis`, nom: nomLead.get(e.leadId)! }
            : e.clientId && nomClient.has(e.clientId) ? { href: `/clients/${e.clientId}?onglet=devis`, nom: nomClient.get(e.clientId)! } : null;
          const statut = `${STATUT_ESTIMATION[e.statut] ?? e.statut}${r && r.verrouillable === false ? " ⚠" : ""}`;
          return {
            id: e.id,
            href: `/estimations/${e.id}`,
            cellules: {
              titre: e.titre,
              dossier: dossier ? { v: dossier.nom, aff: <Link href={dossier.href} className="text-xs hover:underline">{dossier.nom}</Link> } : null,
              type: TYPE_ESTIMATION[e.typeSoumission] ?? e.typeSoumission,
              statut,
              prix,
              modifiee: e.updatedAt.toISOString(),
            },
          };
        })}
      />
    </div>
  );
}
