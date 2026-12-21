import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { TableauDonnees, type Cellule } from "@/components/ui/tableau-donnees";
import { Encadre } from "@/components/ui/encadre";
import { EtatVide } from "@/components/ui/etat-vide";
import { aujourdhuiQuebec } from "@/lib/fuseau-quebec";
import { formatCAD } from "@/lib/utils";
import { afficherCout, afficherTaux, type LigneSource } from "@/lib/rendement/indicateurs";
import { DEFINITIONS } from "@/lib/rendement/definitions";
import { SOURCES_DEPENSE } from "@/lib/rendement/depenses";
import type { LectureSources } from "@/lib/rendement/lecture";
import { BoutonDepense, ListeDepenses } from "./depenses";

/** Données pub plus vieilles que ça : bandeau « Données pub du … ». */
const HEURES_PUB_A_JOUR = 36;

const nb = (n: number) => new Intl.NumberFormat("fr-CA").format(n);
const fmtJour = new Intl.DateTimeFormat("fr-CA", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "America/Toronto" });

/** Cellules d'une ligne (valeur brute pour le tri et le CSV, affichage selon les règles communes). */
function cellules(l: LigneSource): Record<string, Cellule> {
  const marge = l.margePrevuePct == null ? "—" : `${String(l.margePrevuePct).replace(".", ",")} % (${l.projetsBudgetes} / ${l.projetsSignes} projets budgétés)`;
  return {
    source: l.source,
    depense: { v: l.depense, aff: l.depense == null ? "—" : formatCAD(l.depense) },
    leads: l.leads,
    coutParLead: { v: l.coutParLead, aff: afficherCout(l.coutParLead) },
    rdv: l.rdv,
    tauxRdv: { v: l.tauxRdv, aff: afficherTaux(l.rdv, l.leads) },
    coutParRdv: { v: l.coutParRdv, aff: afficherCout(l.coutParRdv) },
    soumissions: l.soumissions,
    contrats: l.contrats,
    tauxConclusion: { v: l.tauxConclusion, aff: afficherTaux(l.contrats, l.soumissions) },
    coutParContrat: { v: l.coutParContrat, aff: afficherCout(l.coutParContrat) },
    valeurSignee: { v: l.valeurSignee, aff: formatCAD(l.valeurSignee) },
    rendement: { v: l.rendement, aff: l.rendement == null ? "—" : `${String(l.rendement).replace(".", ",")} $ / $` },
    margePrevue: { v: l.margePrevuePct, aff: marge },
  };
}

/** Entonnoir horizontal : Leads → RDV → Soumissions → Contrats, nombre et taux entre chaque marche. */
function Entonnoir({ total }: { total: LigneSource }) {
  const marches = [
    { nom: "Leads", n: total.leads, aide: DEFINITIONS.leads },
    { nom: "RDV", n: total.rdv, aide: DEFINITIONS.rdv },
    { nom: "Soumissions", n: total.soumissions, aide: DEFINITIONS.soumissions },
    { nom: "Contrats", n: total.contrats, aide: DEFINITIONS.contrats },
  ];
  const max = Math.max(1, total.leads);
  return (
    <ol className="space-y-2" data-entonnoir-rendement>
      {marches.map((m, i) => (
        <li key={m.nom} title={m.aide} className="grid grid-cols-[7rem_minmax(0,1fr)_auto] items-center gap-3 text-sm">
          <span className="font-medium">{m.nom}</span>
          <span className="h-6 overflow-hidden rounded-md bg-muted">
            <span className="block h-full rounded-md bg-primary/70" style={{ width: `${Math.max(m.n > 0 ? 2 : 0, (m.n / max) * 100)}%` }} />
          </span>
          <span className="tabular-nums">
            <span className="font-semibold">{nb(m.n)}</span>
            {i > 0 && <span className="ml-2 text-muted-foreground">({afficherTaux(m.n, marches[i - 1].n)} de l&apos;étape d&apos;avant)</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Onglet Sources (COHORTE) : entonnoir, tableau par source, « À regarder », dépenses saisies à la main. */
export function OngletSources({ lecture }: { lecture: LectureSources }) {
  const { lignes, total, constats, derniereSyncPub, depensesManuelles, leadsExclus } = lecture;
  const aujourdhui = aujourdhuiQuebec();
  const pubVieille = !derniereSyncPub || Date.now() - derniereSyncPub.getTime() > HEURES_PUB_A_JOUR * 3_600_000;
  const vide = total.leads === 0 && !lignes.some((l) => (l.depense ?? 0) > 0);

  return (
    <div className="space-y-8">
      {pubVieille && (
        <Encadre ton="warning" titre={derniereSyncPub ? `Données pub du ${fmtJour.format(derniereSyncPub)}` : "Aucune donnée pub synchronisée"}>
          La dépense Meta / Google Ads peut manquer ou dater : les coûts des sources de pub sont à lire avec prudence.
        </Encadre>
      )}

      {vide ? (
        <EtatVide cadre titre="Pas encore de lead sur cette période" phrase="Les chiffres apparaissent dès qu'un lead valide arrive ou qu'une dépense est saisie." />
      ) : (
        <>
          <section aria-labelledby="rendement-entonnoir">
            <h2 id="rendement-entonnoir" className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
              Entonnoir
              <span className="ml-2 font-normal normal-case tracking-normal">
                · leads créés dans la période, suivis jusqu&apos;à aujourd&apos;hui{leadsExclus > 0 ? ` (${leadsExclus} exclus : archivés, bidon ou prospection)` : ""}
              </span>
            </h2>
            <Entonnoir total={total} />
          </section>

          {constats.length > 0 && (
            <Encadre ton={constats.some((c) => c.ton === "alerte") ? "warning" : "info"} titre="À regarder">
              <ul className="list-disc space-y-1 pl-4">
                {constats.map((c) => (
                  <li key={c.texte}>{c.texte}</li>
                ))}
              </ul>
            </Encadre>
          )}

          <section aria-labelledby="rendement-sources">
            <h2 id="rendement-sources" className="mb-3 text-sm font-semibold uppercase tracking-wider text-muted-foreground">
              Par source
              <span className="ml-2 font-normal normal-case tracking-normal">· de la dépense au contrat signé</span>
            </h2>
            <TableauDonnees
              data-tableau="rendement-sources"
              colonnes={[
                { cle: "source", titre: "Source" },
                { cle: "depense", titre: "Dépense", type: "montant" },
                { cle: "leads", titre: "Leads", type: "nombre" },
                { cle: "coutParLead", titre: "Coût / lead", type: "montant" },
                { cle: "rdv", titre: "RDV", type: "nombre" },
                { cle: "tauxRdv", titre: "Taux de RDV", type: "pourcent" },
                { cle: "coutParRdv", titre: "Coût / RDV", type: "montant", secondaire: true },
                { cle: "soumissions", titre: "Soumissions", type: "nombre" },
                { cle: "contrats", titre: "Contrats", type: "nombre" },
                { cle: "tauxConclusion", titre: "Taux de conclusion", type: "pourcent" },
                { cle: "coutParContrat", titre: "Coût / contrat", type: "montant" },
                { cle: "valeurSignee", titre: "Valeur signée", type: "montant" },
                { cle: "rendement", titre: "Rendement", type: "nombre", secondaire: true },
                { cle: "margePrevue", titre: "Marge prévue", type: "pourcent", secondaire: true },
              ]}
              lignes={lignes.map((l) => ({ id: l.source, cellules: cellules(l) }))}
              totaux={{ ...cellules(total), source: "Total" }}
              triInitial={{ cle: "leads", sens: "desc" }}
              exportCsv="rendement-sources"
            />
            <p className="mt-2 text-xs text-muted-foreground">{DEFINITIONS.depense}</p>
          </section>
        </>
      )}

      <section aria-labelledby="rendement-depenses" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="rendement-depenses" className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
            Dépenses saisies à la main
            <span className="ml-2 font-normal normal-case tracking-normal">· pancartes, salon, imprimés… (pas une écriture comptable)</span>
          </h2>
          <BoutonDepense sources={SOURCES_DEPENSE} aujourdhui={aujourdhui} />
        </div>
        <ListeDepenses depenses={depensesManuelles} sources={SOURCES_DEPENSE} aujourdhui={aujourdhui} />
      </section>

      <nav aria-label="Liens" className="flex flex-wrap gap-4 text-sm">
        <Link href="/site-web" className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
          Trafic du site <ArrowRight className="h-4 w-4" />
        </Link>
      </nav>
    </div>
  );
}
