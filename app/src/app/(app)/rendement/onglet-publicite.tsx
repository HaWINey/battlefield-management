import { Suspense } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Encadre } from "@/components/ui/encadre";
import { formatCAD } from "@/lib/utils";
import { prismaOrg } from "@/lib/organisation/db";
import { getOrgId } from "@/lib/organisation/contexte";
import { ORG_OPERATEUR_ID } from "@/lib/organisation/parametres";
import { calculerCoutParEtape, depensesParSource, leadsAttribues } from "@/lib/marketing/cout-par-lead";
import { etatSynchroPubs, RETARD_MAX_MS, type EtatSynchroPub } from "@/lib/marketing/etat-synchro";
import { jourCivil, performancePubs, statutCapi } from "@/lib/marketing/performance-pubs";
import { afficherCout, afficherTaux, coutSi } from "@/lib/rendement/indicateurs";
import type { PeriodeRendement } from "@/lib/rendement/periode";
import { TableauPubs } from "../pubs/tableau";
import { BoutonSynchro } from "../pubs/boutons";
import { CampagnesPub, CampagnesPubChargement } from "../marketing-analyse/campagnes";

/**
 * L7-03 — Onglet « Publicité » de /rendement : état de la synchro Meta / Google + UN bouton « Synchroniser », bandeau si
 * une synchro a plus de 12 h ou a échoué, tuiles, campagnes (composant de /marketing-analyse), tableau des pubs
 * (composant de /pubs), envois à Meta (Conversions API) repliés. Les pages /pubs et /marketing-analyse restent en
 * service (leur retrait attend l'avis de l'admin) : rien n'est déplacé, les composants sont importés tels quels.
 */

const quand = (iso: string) =>
  new Intl.DateTimeFormat("fr-CA", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Toronto" }).format(new Date(iso));

/** « il y a 12 min », « il y a 3 h », sinon la date. */
function ilYa(iso: string | null, maintenant: Date): string {
  if (!iso) return "jamais synchronisé";
  const min = Math.max(0, Math.round((maintenant.getTime() - new Date(iso).getTime()) / 60_000));
  if (min < 60) return `synchronisé il y a ${min} min`;
  if (min < 48 * 60) return `synchronisé il y a ${Math.round(min / 60)} h`;
  return `synchronisé le ${quand(iso)}`;
}

/** Synchro à signaler : échec en cours, ou dernière réussite de plus de 12 h. Jamais synchronisée = plateforme pas branchée. */
const aSignaler = (e: EtatSynchroPub, maintenant: Date) =>
  e.echecs > 0 || (!!e.derniereReussite && maintenant.getTime() - new Date(e.derniereReussite).getTime() > RETARD_MAX_MS);

function Tuile({ libelle, valeur, detail }: { libelle: string; valeur: string; detail?: string }) {
  return (
    <Card>
      <CardContent className="p-3">
        <p className="text-xs text-muted-foreground">{libelle}</p>
        <p className="text-xl font-semibold tabular-nums">{valeur}</p>
        {detail && <p className="text-xs text-muted-foreground">{detail}</p>}
      </CardContent>
    </Card>
  );
}

async function lireTotaux(periode: PeriodeRendement) {
  const { db } = await prismaOrg();
  const leads = await leadsAttribues(db, periode.debut, periode.fin);
  const [depenses, declares] = await Promise.all([
    depensesParSource(db, periode.debut, periode.fin, leads),
    db.adInsight.groupBy({
      by: ["platform"],
      where: { date: { gte: jourCivil(periode.debut), lt: jourCivil(periode.fin) } },
      _sum: { leads: true },
    }),
  ]);
  const meta = calculerCoutParEtape(depenses, leads, "Facebook / Instagram (pub)");
  const google = calculerCoutParEtape(depenses, leads, "Google Ads");
  const clics = depenses.filter((d) => d.source === "Facebook / Instagram (pub)" || d.source === "Google Ads").reduce((t, d) => t + d.clics, 0);
  const depense = Math.round((meta.depense + google.depense) * 100) / 100;
  const n = meta.leads + google.leads;
  const rdv = meta.rdv + google.rdv;
  const contrats = meta.contrats + google.contrats;
  const leadsDeclares = declares.reduce((t, d) => t + (d._sum.leads ?? 0), 0);
  return { depense, clics, leads: n, rdv, contrats, leadsDeclares, meta, google };
}

export async function OngletPublicite({ periode }: { periode: PeriodeRendement }) {
  const maintenant = new Date();
  const orgId = await getOrgId();
  const operatrice = orgId === ORG_OPERATEUR_ID;
  const [etats, t, perf, capi] = await Promise.all([
    etatSynchroPubs(orgId, maintenant).catch(() => [] as EtatSynchroPub[]),
    lireTotaux(periode),
    performancePubs(periode.jours, maintenant, periode),
    operatrice ? statutCapi(5).catch(() => null) : Promise.resolve(null),
  ]);
  const enRetard = etats.filter((e) => aSignaler(e, maintenant));
  const envoyes = capi?.parStatut.ENVOYE ?? 0;
  const aEnvoyer = envoyes + (capi?.parStatut.ECHEC ?? 0) + (capi?.parStatut.EN_ATTENTE ?? 0);

  return (
    <div className="space-y-6" data-onglet="publicite">
      <div className="flex flex-wrap items-start justify-between gap-3" data-etat-synchro>
        <p className="text-sm text-muted-foreground">
          {etats.length
            ? etats.map((e) => `${e.nom} : ${e.echecs > 0 ? `en échec (${e.echecs} fois de suite)` : ilYa(e.derniereReussite, maintenant)}`).join(" · ")
            : "État de la synchro inconnu."}
        </p>
        <BoutonSynchro />
      </div>

      {enRetard.length > 0 && (
        <Encadre ton="warning" titre="Données de pub en retard">
          {enRetard.map((e) => (
            <p key={e.plateforme}>
              {e.nom} : {e.echecs > 0 ? `la synchro a échoué ${e.echecs} fois de suite${e.dernierMessage ? ` (${e.dernierMessage})` : ""}` : "aucune synchro depuis plus de 12 h"}
              {e.derniereReussite ? `, dernière réussite le ${quand(e.derniereReussite)}` : ""}. Les dépenses peuvent être incomplètes.
            </p>
          ))}
        </Encadre>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6" data-tuiles-pub>
        <Tuile libelle="Dépense pub" valeur={formatCAD(t.depense)} detail={`Meta ${formatCAD(t.meta.depense)} · Google ${formatCAD(t.google.depense)}`} />
        <Tuile libelle="Clics" valeur={new Intl.NumberFormat("fr-CA").format(t.clics)} />
        <Tuile libelle="Leads CRM" valeur={String(t.leads)} detail={`${t.leadsDeclares} déclarés par Meta / Google`} />
        <Tuile libelle="Coût par lead" valeur={afficherCout(coutSi(t.depense, t.leads))} />
        <Tuile libelle="Coût par RDV" valeur={afficherCout(coutSi(t.depense, t.rdv))} detail={`${t.rdv} RDV · ${afficherTaux(t.rdv, t.leads)} des leads`} />
        <Tuile libelle="Coût par contrat" valeur={afficherCout(coutSi(t.depense, t.contrats))} detail={`${t.contrats} contrat${t.contrats > 1 ? "s" : ""}`} />
      </div>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">Campagnes</h2>
        <Suspense fallback={<CampagnesPubChargement />}>
          <CampagnesPub jours={periode.jours} />
        </Suspense>
      </section>

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">Pubs Meta : du lead au contrat</h2>
        <TableauPubs pubs={perf.pubs} jours={periode.jours} />
      </section>

      {capi && (
        <details className="rounded-lg border px-4 py-3 text-sm" data-capi>
          <summary className="cursor-pointer">
            Conversions renvoyées à Meta : {aEnvoyer ? afficherTaux(envoyes, aEnvoyer) : "aucun envoi"} · état : {capi.etat}
          </summary>
          <div className="mt-2 space-y-1 text-muted-foreground">
            <p>
              Chaque changement d&apos;étape d&apos;un lead Meta est envoyé à la Conversions API.{" "}
              {Object.entries(capi.parStatut).map(([s, n]) => `${s} ${n}`).join(" · ") || "Aucun envoi pour l'instant."}
            </p>
            {capi.erreurs.length > 0 && (
              <p className="text-destructive">
                {capi.erreurs.length} échec{capi.erreurs.length > 1 ? "s" : ""} récent{capi.erreurs.length > 1 ? "s" : ""}, le dernier le {quand(capi.erreurs[0].moment)} ({capi.erreurs[0].lead}).
              </p>
            )}
            <p>Détail des envois et rattrapage : page Pubs (/pubs).</p>
          </div>
        </details>
      )}
    </div>
  );
}
