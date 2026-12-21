import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { prismaOrg } from "@/lib/organisation/db";
import { PAS_PROSPECTION } from "@/lib/marketing/cout-par-lead";
import { entonnoirLeads, validiteEntonnoir } from "@/lib/leads/historique-etapes";
import { raisonInvalide, sourceRendement } from "@/lib/rendement/sources";
import { afficherTaux, delaisPremierContact, delaiVisiteSoumission, HEURES_JAMAIS_APPELE } from "@/lib/rendement/indicateurs";
import { delaiVisiteSoumissionJours, finDeVisite, SEUIL_VISITE_SOUMISSION_H } from "@/lib/rendement/delais";
import { SEUIL_PREMIER_APPEL_MIN } from "@/lib/rendement/heures-ouvrables";
import type { PeriodeRendement } from "@/lib/rendement/periode";
import { CartesEntonnoir } from "../leads/entonnoir/cartes";

/**
 * L7-04 — Onglet « Étapes » de /rendement : jusqu'où vont les leads (cartes partagées avec /leads/entonnoir, sans la
 * carte « Par source », qui est dans l'onglet Sources), délai du premier appel et délai visite → soumission.
 * Leads VALIDES seulement (définition L7-01). Pas de lien vers une liste de leads : /leads n'a pas encore de filtre pour
 * ces cas (à ajouter plus tard si l'admin le veut).
 */

const H = 3_600_000;

/** « 4 min », « 1 h 25 », « 3 j 2 h » ; « — » sans valeur. */
function duree(min: number | null): string {
  if (min == null) return "—";
  if (min < 60) return `${String(Math.round(min * 10) / 10).replace(".", ",")} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ${String(Math.round(min % 60)).padStart(2, "0")}`;
  return `${Math.floor(h / 24)} j ${h % 24} h`;
}

const jours = (j: number | null) => (j == null ? "—" : `${String(j).replace(".", ",")} j`);

async function lireDelais(periode: PeriodeRendement) {
  const { db } = await prismaOrg();
  const [leads, quotes] = await Promise.all([
    db.lead.findMany({
      where: { createdAt: { gte: periode.debut, lt: periode.fin }, AND: [PAS_PROSPECTION] },
      select: {
        source: true, metaLeadId: true, createdAt: true, premierAppelLe: true, premierContactLe: true,
        title: true, description: true, details: true, phone: true, stage: true, archivedAt: true,
      },
      take: 5000,
    }),
    db.quote.findMany({
      where: { premierEnvoiLe: { gte: periode.debut, lt: periode.fin }, brouillonAnnuleLe: null },
      select: {
        premierEnvoiLe: true,
        lead: {
          select: {
            title: true, description: true, details: true, phone: true, stage: true, archivedAt: true, rdvAt: true,
            appointments: { select: { dateHeure: true, dureeMin: true, statut: true } },
          },
        },
      },
      take: 2000,
    }),
  ]);

  const valides = leads.filter((l) => raisonInvalide(validiteEntonnoir(l)) === null);
  const appels = delaisPremierContact(
    valides.map((l) => ({
      source: sourceRendement({ source: l.source, metaLeadgen: !!l.metaLeadId, canalSite: null, clientRepete: false }),
      createdAt: l.createdAt,
      premierAppelLe: l.premierAppelLe,
      premierContactLe: l.premierContactLe,
    })),
  );

  const envois = quotes
    .filter((q) => q.lead && raisonInvalide(validiteEntonnoir(q.lead)) === null)
    .map((q) => {
      const fin = finDeVisite(q.lead!.appointments, q.lead!.rdvAt, q.premierEnvoiLe ?? undefined);
      const delaiJours = delaiVisiteSoumissionJours(fin, q.premierEnvoiLe);
      const enRetard = delaiJours != null && !!fin && !!q.premierEnvoiLe && q.premierEnvoiLe.getTime() - fin.getTime() > SEUIL_VISITE_SOUMISSION_H * H;
      return { premierEnvoiLe: q.premierEnvoiLe, delaiJours, enRetard };
    });
  const visite = delaiVisiteSoumission(envois, periode);
  const auDela = envois.filter((q) => q.enRetard).length;
  return { appels, visite, auDela };
}

function Chiffre({ libelle, valeur, detail }: { libelle: string; valeur: string; detail?: string }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-muted-foreground">{libelle}</p>
      <p className="text-xl font-semibold tabular-nums">{valeur}</p>
      {detail && <p className="text-xs text-muted-foreground">{detail}</p>}
    </div>
  );
}

export async function OngletEtapes({ periode }: { periode: PeriodeRendement }) {
  const [e, d] = await Promise.all([entonnoirLeads(periode.debut, periode.fin), lireDelais(periode)]);
  const { appels, visite, auDela } = d;

  return (
    <div className="space-y-6" data-onglet="etapes">
      <div className="grid gap-6 lg:grid-cols-2">
        <Card data-carte="delai-premier-appel">
          <CardHeader className="pb-2"><CardTitle className="text-base">Délai du premier appel</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-3 gap-3">
              <Chiffre libelle="Médiane" valeur={duree(appels.medianeAppelMin)} detail={`${appels.appeles} lead${appels.appeles > 1 ? "s" : ""} appelé${appels.appeles > 1 ? "s" : ""}`} />
              <Chiffre libelle={`Appelés en ${SEUIL_PREMIER_APPEL_MIN} min`} valeur={afficherTaux(appels.appelesDansLeDelai, appels.base)} detail={`${appels.appelesDansLeDelai} sur ${appels.base}`} />
              <Chiffre libelle="Jamais appelés" valeur={String(appels.jamaisAppeles)} detail={`aucun appel après ${HEURES_JAMAIS_APPELE} h`} />
            </div>
            <p className="text-xs text-muted-foreground">
              Minutes ouvrables (8 h à 20 h, heure de Québec) entre l&apos;arrivée du lead et le premier appel ; leads valides reçus sur la période, porte-à-porte exclu.
              Premier contact tout canal (Alex comprise) : {duree(appels.medianeContactMin)} en médiane.
            </p>
          </CardContent>
        </Card>
        <Card data-carte="delai-visite-soumission">
          <CardHeader className="pb-2"><CardTitle className="text-base">Délai visite → soumission</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Chiffre libelle="Médiane" valeur={jours(visite.medianeJours)} detail={`${visite.n} soumission${visite.n > 1 ? "s" : ""} envoyée${visite.n > 1 ? "s" : ""} après une visite`} />
              <Chiffre libelle={`Au-delà de ${SEUIL_VISITE_SOUMISSION_H} h`} valeur={String(auDela)} detail={visite.n ? afficherTaux(auDela, visite.n) : undefined} />
            </div>
            <p className="text-xs text-muted-foreground">
              Soumissions envoyées pour la première fois sur la période : temps entre la fin de la visite et l&apos;envoi.
            </p>
          </CardContent>
        </Card>
      </div>

      <CartesEntonnoir e={e} />
      {e.exclus > 0 && (
        <p className="text-xs text-muted-foreground">
          {e.exclus} lead{e.exclus > 1 ? "s" : ""} écarté{e.exclus > 1 ? "s" : ""} (bidon ou supprimé{e.exclus > 1 ? "s" : ""} de la liste), comme dans le reste de la page Rendement.
        </p>
      )}
    </div>
  );
}
