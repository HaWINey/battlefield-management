import { NextResponse } from "next/server";
import { syncMetaInsights } from "@/lib/marketing/meta-ads";
import { syncGoogleInsights } from "@/lib/marketing/google-ads";
import { appelInterneValide } from "@/lib/securite/secret";
import { tacheOperatrice } from "@/lib/organisation/taches";
import { avecOrganisation, getOrgId } from "@/lib/organisation/contexte";
import { organisationsAvecLiaisonActive } from "@/lib/integrations/liaisons-pub-db";
import { suivreLiaisonsEnAttente } from "@/lib/integrations/liaisons-pub-flux";
import { estCoupureVoulue, noterResultatSynchro } from "@/lib/marketing/etat-synchro";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Synchronisation des métriques publicitaires (Meta + Google Ads) : AdInsight (campagnes),
 * AdInsightDetail (pubs) et AdEntity (structure, statut, budget). Appelée par le cron de l'hôte
 * toutes les 3 heures (crontab de admin : 15 *\/3 * * *). `?jours=365` = rattrapage (max 400, défaut 30).
 * Tolère qu'une seule plateforme soit connectée.
 *
 * Par organisation : Exemple d'abord (comptes de .env, inchangé), puis chaque entreprise qui a une liaison ACTIVE
 * (accès partenaire, lots I3 / I4) — chacune dans SON contexte, avec SES numéros seulement (integrationDe). Avant :
 * suivi des liaisons approuvées en attente (invitation Google acceptée, partage Meta reçu → active).
 *
 * L2A-40 : chaque passage met à jour le compteur d'échecs de l'organisation et de la plateforme (lib/marketing/etat-synchro.ts) ;
 * à 2 échecs de suite ou plus de 12 h sans réussite, l'admin est prévenu. Une erreur → `ok: false` (avant : toujours ok: true).
 */
export async function POST(request: Request) {
  if (!appelInterneValide(request)) {
    return NextResponse.json({ error: "Non autorisé" }, { status: 401 });
  }
  const jours = Math.min(Math.max(Number(new URL(request.url).searchParams.get("jours")) || 30, 1), 400);
  const out: Record<string, unknown> = { jours };
  let echec = false;
  /** Synchro d'une plateforme dans l'organisation ACTIVE, avec son compteur d'échecs. */
  const synchroniser = async (nom: "meta" | "google", sync: (j: number) => Promise<unknown>) => {
    const orgId = await getOrgId();
    try {
      const r = await sync(jours);
      await noterResultatSynchro(orgId, nom, null);
      return r;
    } catch (e) {
      await noterResultatSynchro(orgId, nom, (e as Error).message ?? String(e));
      throw e;
    }
  };
  const plateformes = [
    ["meta", syncMetaInsights],
    ["google", syncGoogleInsights],
  ] as const;
  for (const [nom, sync] of plateformes) {
    try {
      out[nom] = await tacheOperatrice(() => synchroniser(nom, sync));
    } catch (e) {
      if (!estCoupureVoulue((e as Error).message ?? "")) echec = true;
      out[nom] = { error: (e as Error).message.slice(0, 200) };
    }
  }

  try {
    out.liaisons = await suivreLiaisonsEnAttente();
  } catch (e) {
    out.liaisons = { error: (e as Error).message.slice(0, 200) };
  }

  // Entreprises : une erreur chez l'une n'empêche pas les autres ; les messages ne contiennent aucun secret.
  const entreprises: Record<string, Record<string, unknown>> = {};
  for (const [nom, sync] of plateformes) {
    let orgs: string[] = [];
    try {
      orgs = nom === "meta" ? await organisationsAvecLiaisonActive("meta", ["META_COMPTE_PUB"]) : await organisationsAvecLiaisonActive("google_ads");
    } catch (e) {
      entreprises[`*`] = { error: (e as Error).message.slice(0, 200) };
    }
    for (const orgId of orgs) {
      const r = (entreprises[orgId] ??= {});
      try {
        r[nom] = await avecOrganisation(orgId, () => synchroniser(nom, sync));
      } catch (e) {
        if (!estCoupureVoulue((e as Error).message ?? "")) echec = true;
        r[nom] = { error: (e as Error).message.slice(0, 200) };
      }
    }
  }
  if (Object.keys(entreprises).length) out.entreprises = entreprises;
  // Statut 200 gardé (le cron de l'hôte ne fait que journaliser la réponse dans $HOME/crm-ads-sync.log).
  return NextResponse.json({ ok: !echec, ...out });
}
