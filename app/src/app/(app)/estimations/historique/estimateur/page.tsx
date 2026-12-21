import Link from "next/link";
import { AlertTriangle, Boxes, Hammer, Target, Wand2 } from "lucide-react";
import { requireRole } from "@/lib/session";
import { getOrgId } from "@/lib/organisation/contexte";
import { PageHeader } from "@/components/page-header";
import { TableauDonnees } from "@/components/ui/tableau-donnees";
import { cn, formatDateQuebec } from "@/lib/utils";
import { modeHistorique } from "@/lib/historique/revision-donnees";
import { nouveauxDocumentsDepuis, propositionCourante } from "@/lib/historique/estimateur-donnees";
import { nombreARevoir } from "@/lib/historique/suivi";
import type { Proposition, Validation } from "@/lib/historique/estimateur-propose";
import type { StatistiquesPoste } from "@/lib/historique/postes";
import { BoutonAnalyser, ValeursProposees } from "./valeurs";
import { $, affichage, pct, u } from "./affichage";
import type { ValeurAffichee } from "./types";

export const dynamic = "force-dynamic";

/** « Votre estimateur d'après votre historique » : résumé, validation, valeurs proposées, postes et provenance. */
export default async function EstimateurHistoriquePage() {
  const user = await requireRole("ADMIN", "OFFICE");
  const orgId = await getOrgId();
  const [mode, courant, aRevoir] = await Promise.all([modeHistorique(orgId), propositionCourante(orgId), nombreARevoir(orgId)]);
  const admin = user.role === "ADMIN" || user.role === "SUPERADMIN";
  const permis = mode === "permis";
  const pe = courant?.proposition ?? null;
  const resume = (pe?.resume ?? null) as (Proposition["resume"] & { ambiguesRestantes?: number; fusionsIa?: number }) | null;
  const validation = (pe?.validation ?? null) as Validation | null;
  const nouveaux = pe ? await nouveauxDocumentsDepuis(orgId, pe.createdAt) : 0;
  const valeurs: ValeurAffichee[] = (courant?.valeurs ?? []).map((v) => ({
    id: v.id, cle: v.cle ?? v.id, section: v.section ?? "AUTRE", titre: v.titre ?? v.cibleType, explication: v.explication ?? "", origine: v.origine,
    confiance: v.confiance, indicative: v.indicative, statut: v.statut, nbSources: v.nbSources,
    periode: v.periodeDebut ? `${v.periodeDebut.toISOString().slice(0, 7)} → ${(v.periodeFin ?? v.periodeDebut).toISOString().slice(0, 7)}` : null,
    ...affichage(v),
    ...(v.cibleType === "GabaritSoumission" && Array.isArray((v.valeurProposee as { lignes?: unknown }).lignes) ? { lignes: ((v.valeurProposee as { lignes: unknown[] }).lignes).map(String) } : {}),
  }));
  const acceptees = valeurs.filter((v) => v.statut === "ACCEPTEE").length;
  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow="Historique et calibration"
        title="Votre estimateur d'après votre historique"
        description={pe?.mode === "ADAPTER"
          ? "Votre catalogue existe : voici les écarts poste par poste et les corrections proposées. Rien n'entre dans votre estimateur sans votre accord."
          : "Votre estimateur construit à partir de vos soumissions, factures et rapports validés. Rien n'entre dans votre catalogue sans votre accord."}
        stats={pe ? [
          { label: "Postes", valeur: resume?.postes ?? 0, icone: <Boxes />, detail: pe.mode === "CONSTRUIRE" ? "estimateur à construire" : "estimateur à adapter" },
          { label: "Valeurs proposées", valeur: valeurs.filter((v) => v.section !== "ECART").length, icone: <Hammer />, detail: `${acceptees} acceptée(s)` },
          ...(validation?.ecartMoyenPct !== null && validation?.ecartMoyenPct !== undefined
            ? [{ label: "Écart moyen (recalcul)", valeur: validation.ecartMoyenPct, format: "pct" as const, icone: <Target />, detail: `objectif ±${validation.objectifPct} %`, positif: validation.ecartMoyenPct <= validation.objectifPct, alerte: validation.ecartMoyenPct > validation.objectifPct }]
            : []),
          { label: "Soumissions recalculées", valeur: validation?.n ?? 0, icone: <Wand2 />, detail: validation ? `${validation.dansObjectif} dans l'objectif` : undefined },
        ] : []}
      >
        <Link href="/estimations/historique" className="rounded-md border px-3 py-2 text-sm hover:bg-muted">Historique</Link>
        <Link href="/estimations/historique/revision" className="rounded-md border px-3 py-2 text-sm hover:bg-muted">Révision</Link>
      </PageHeader>

      {aRevoir > 0 && (
        <Link href="/estimations/historique/a-revoir" className="flex items-center gap-2 rounded-lg border border-warning/50 bg-warning-doux p-3 text-sm text-warning hover:bg-warning-doux" data-bandeau-a-revoir>
          <AlertTriangle className="size-4 shrink-0" /> {aRevoir} valeur(s) déjà acceptée(s) à revoir : leur source a changé. Votre catalogue n&apos;a pas bougé.
        </Link>
      )}

      {!pe && (
        <section className="space-y-3 rounded-lg border bg-card p-4 text-sm">
          <p>Une fois vos documents <strong>validés</strong>, l&apos;analyse regroupe vos lignes en postes, calcule vos prix habituels (en dollars d&apos;aujourd&apos;hui), déduit vos coûts et vos marges, puis recalcule vos anciennes soumissions avec l&apos;estimateur proposé pour mesurer son écart.</p>
          {permis && <BoutonAnalyser libelle="Analyser mon historique" />}
        </section>
      )}

      {pe && resume && (
        <section className="grid gap-3 rounded-lg border bg-card p-3 text-sm md:grid-cols-2" data-resume-estimateur>
          <div className="space-y-1">
            <h2 className="font-semibold">Résumé (version {pe.version}, {formatDateQuebec(pe.createdAt)})</h2>
            <p>D&apos;après <strong>{resume.soumissions}</strong> soumission(s), <strong>{resume.factures}</strong> facture(s) ou liste(s) de prix et <strong>{resume.rapports}</strong> rapport(s) validés.</p>
            {resume.typesTravaux.length > 0 && <p className="text-xs text-muted-foreground">Types de travaux : {resume.typesTravaux.slice(0, 8).map((t) => `${t.categorie.toLowerCase()} (${t.postes})`).join(", ")}.</p>}
            {Object.entries(resume.markupEstime).map(([t, m]) => m && (
              <p key={t} className="text-xs">Marge estimée {t === "EXTERIEUR" ? "extérieur" : "intérieur"} : × {m.valeur} {m.origine === "FACTURE" ? `(d'après ${m.paires} poste(s) avec factures)` : "(votre markup actuel : hypothèse, aucune facture à comparer)"}</p>
            ))}
            {resume.indiceParDefaut && <p className="flex items-center gap-1 text-xs text-warning"><AlertTriangle className="size-3.5" /> Ajustement à l&apos;inflation par défaut (4 %/an) : l&apos;indice des prix de la construction n&apos;est pas encore saisi pour toute la période.</p>}
            {(resume.ambiguesRestantes ?? 0) > 0 && <p className="text-xs text-muted-foreground">{resume.ambiguesRestantes} paire(s) de postes semblables gardées séparées{resume.fusionsIa ? ` (${resume.fusionsIa} fusionnée(s) par l'IA)` : ""}.</p>}
          </div>
          <div className="space-y-2">
            {nouveaux > 0 && <p className="rounded bg-info-doux p-2 text-xs text-info">{nouveaux} document(s) validé(s) depuis cette analyse : relancez-la pour que votre estimateur continue de s&apos;adapter.</p>}
            {permis && <BoutonAnalyser libelle="Relancer l'analyse" />}
            {!permis && <p className="text-xs text-muted-foreground">Fonction retirée : lecture seule.</p>}
          </div>
        </section>
      )}

      {validation && validation.n > 0 && (
        <section className="space-y-2 rounded-lg border bg-card p-3 text-sm" data-validation>
          <h2 className="font-semibold">Validation : vos anciennes soumissions recalculées</h2>
          <p className="text-xs text-muted-foreground">{validation.methode} Objectif : ±{validation.objectifPct} %.</p>
          <p>Écart moyen <strong className={cn((validation.ecartMoyenPct ?? 99) <= validation.objectifPct ? "text-success" : "text-warning")}>{validation.ecartMoyenPct} %</strong>
            {" "}(médian {validation.ecartMedianPct} %) : <strong>{validation.dansObjectif}</strong> sur {validation.n} dans l&apos;objectif ; couverture moyenne {validation.couvertureMoyennePct} %.</p>
          <TableauDonnees
            data-tableau="validation-soumissions"
            exportCsv="validation-estimateur"
            dense
            recherche={validation.pieces.length > 15}
            colonnes={[
              { cle: "soumission", titre: "Soumission" },
              { cle: "date", titre: "Date", type: "date" },
              { cle: "soumis", titre: "Soumis", type: "montant", total: "somme" },
              { cle: "estime", titre: "Estimateur proposé", type: "montant", total: "somme" },
              { cle: "ecart", titre: "Écart", type: "pourcent" },
              { cle: "couverture", titre: "Couverture", type: "pourcent", secondaire: true },
            ]}
            lignes={validation.pieces.map((p) => ({
              id: p.documentId,
              href: `/estimations/historique/revision/${p.documentId}`,
              cellules: {
                soumission: p.nom,
                date: p.date,
                soumis: { v: p.soumis, aff: $(p.soumis) },
                estime: { v: p.estime, aff: $(p.estime) },
                ecart: { v: p.ecartPct, aff: <span className={cn("font-medium", Math.abs(p.ecartPct) <= validation.objectifPct ? "text-success" : "text-warning")}>{pct(p.ecartPct)}</span> },
                couverture: { v: p.couverturePct, aff: `${p.couverturePct} % (${p.lignesCouvertes}/${p.lignesTotal})` },
              },
            }))}
          />
        </section>
      )}

      {pe && <ValeursProposees propositionId={pe.id} valeurs={valeurs} peutDecider={permis && admin && pe.statut !== "REMPLACEE"} />}

      {courant && courant.postes.length > 0 && (
        <section className="space-y-2 rounded-lg border bg-card p-3 text-sm" data-postes>
          <h2 className="font-semibold">Vos postes ({courant.postes.length})</h2>
          <TableauDonnees
            data-tableau="postes-historique"
            exportCsv="postes-historique"
            dense
            recherche={courant.postes.length > 15}
            colonnes={[
              { cle: "poste", titre: "Poste" },
              { cle: "unite", titre: "Unité" },
              { cle: "sources", titre: "Sources", type: "nombre" },
              { cle: "vendu", titre: "Vendu (P25–P75, médiane)", type: "montant" },
              { cle: "cout", titre: "Coût", type: "montant" },
              { cle: "ecart", titre: "Vs estimateur", type: "pourcent", secondaire: true },
              { cle: "catalogue", titre: "Catalogue", secondaire: true },
            ]}
            lignes={courant.postes.map((p) => {
              const s = p.statistiques as unknown as (StatistiquesPoste & { ecartEstimateurPct: number | null; lien: { code: string; existant: boolean; nom: string } | null }) | null;
              return {
                id: p.id,
                cellules: {
                  poste: { v: p.libelle, aff: <>{p.libelle}{s?.vendu?.ancien && <span className="ml-1 rounded bg-muted px-1 text-xs">repère ancien</span>}</> },
                  unite: u(p.unite),
                  sources: { v: p.nbSources, aff: <>d&apos;après {p.nbSources}</> },
                  vendu: s?.vendu ? { v: s.vendu.mediane, aff: `${$(s.vendu.p25)} – ${$(s.vendu.p75)} (${$(s.vendu.mediane)})` } : null,
                  cout: s?.cout ? { v: s.cout.mediane, aff: $(s.cout.mediane) } : null,
                  ecart: s?.ecartEstimateurPct !== null && s?.ecartEstimateurPct !== undefined ? { v: s.ecartEstimateurPct, aff: `vous vendez ${pct(s.ecartEstimateurPct)}` } : null,
                  catalogue: s?.lien ? `${s.lien.existant ? "existant" : "à créer"} : ${s.lien.nom}` : null,
                },
              };
            })}
          />
        </section>
      )}
    </div>
  );
}
