import Link from "next/link";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { requireRole } from "@/lib/session";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { TableauDonnees } from "@/components/ui/tableau-donnees";
import { cn } from "@/lib/utils";
import { chargerStatsInfolettre, type NumeroStats, type StatsEdition } from "@/lib/infolettre/stats";
import { lienApercu } from "@/lib/infolettre/liens";
import type { Edition } from "@/lib/infolettre/gabarit";
import { actionBloquer, actionDebloquer, actionPause, actionPreparer, actionTest } from "./actions";
import { BoutonInfolettre } from "./boutons";

export const dynamic = "force-dynamic";

const pct = (n: number, d: number) => (d > 0 ? `${Math.round((n / d) * 100)} %` : "—");
/** Taux en nombre (tri du tableau commun) ; null sans envoi. */
const taux = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 100) : null);
const quand = (d: Date | null) =>
  d ? new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" }).format(d) : "—";
const jour = (d: Date | null) => (d ? new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", day: "numeric", month: "short", year: "numeric" }).format(d) : "—");

const EDITIONS: { cle: Edition; nom: string }[] = [
  { cle: "clients", nom: "Clients" },
  { cle: "referencement", nom: "Partenaires · référencement" },
  { cle: "soustraitants", nom: "Partenaires · sous-traitants" },
];
const NOM_EDITION: Record<Edition, string> = { clients: "Clients", referencement: "Référencement", soustraitants: "Sous-traitants" };
const NOM_MISE: Record<string, string> = { classique: "Classique", magazine: "Magazine", cartes: "Cartes", lettre: "Lettre" };

function Tuile({ libelle, valeur, sous }: { libelle: string; valeur: string; sous?: string }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <p className="text-xs text-muted-foreground">{libelle}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{valeur}</p>
      {sous ? <p className="mt-0.5 text-xs text-muted-foreground">{sous}</p> : null}
    </div>
  );
}

function Statut({ n }: { n: NumeroStats }) {
  if (n.statut === "ENVOYEE") return <Badge variant="secondary">Envoyée</Badge>;
  if (n.statut === "BLOQUEE") return <Badge className="bg-destructive-doux text-destructive hover:bg-destructive-doux">Bloquée</Badge>;
  return <Badge className="bg-success-doux text-success hover:bg-success-doux">Prête</Badge>;
}

function LignesEditions({ editions }: { editions: StatsEdition[] }) {
  return (
    <TableauDonnees
      data-tableau="infolettre-editions"
      vide="Aucun envoi pour ce numéro."
      dense
      mobile="defilement"
      colonnes={[
        { cle: "edition", titre: "Édition" },
        { cle: "envoyes", titre: "Envoyés", type: "nombre", total: "somme" },
        { cle: "ouvertures", titre: "Ouvertures", type: "pourcent" },
        { cle: "clics", titre: "Clics", type: "pourcent" },
        { cle: "echecs", titre: "Échecs", type: "nombre", total: "somme" },
      ]}
      lignes={editions.map((e) => ({
        id: e.campagneId,
        href: `/campagnes/${e.campagneId}`,
        cellules: {
          edition: {
            v: NOM_EDITION[e.edition],
            aff: <>{NOM_EDITION[e.edition]}{e.enAttente > 0 && <span className="ml-2 text-xs font-normal text-muted-foreground">({e.enAttente} en cours)</span>}</>,
          },
          envoyes: e.envoyes,
          // Valeur brute = taux (tri, CSV) ; le nombre reste entre parenthèses à l'affichage.
          ouvertures: { v: taux(e.ouvreurs, e.envoyes), aff: <>{pct(e.ouvreurs, e.envoyes)} <span className="text-xs text-muted-foreground">({e.ouvreurs})</span></> },
          clics: { v: taux(e.cliqueurs, e.envoyes), aff: <>{pct(e.cliqueurs, e.envoyes)} <span className="text-xs text-muted-foreground">({e.cliqueurs})</span></> },
          echecs: { v: e.echecs, aff: <span className={cn(e.echecs > 0 && "text-destructive")}>{e.echecs}</span> },
        },
      }))}
    />
  );
}

export default async function InfolettrePage() {
  await requireRole("ADMIN", "OFFICE");
  const s = await chargerStatsInfolettre();
  const p = s.prochain;
  const abonnesTotal = s.abonnes.clients + s.abonnes.referencement + s.abonnes.soustraitants;
  const dernier = s.historique[0];

  return (
    <div className="space-y-6">
      <Link href="/marketing-analyse" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-3.5 w-3.5" /> Marketing &amp; analyse
      </Link>
      <PageHeader title="Infolettre" description="Préparée le dimanche à 18 h, envoyée automatiquement le mardi à 9 h, sauf si tu la bloques." />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tuile libelle="Abonnés" valeur={String(abonnesTotal)} sous={`${s.abonnes.clients} clients · ${s.abonnes.referencement} partenaires · ${s.abonnes.soustraitants} sous-traitants`} />
        <Tuile libelle="Numéros envoyés" valeur={String(s.historique.length)} sous={dernier ? `dernier le ${jour(dernier.envoyeeAt)}` : "aucun encore"} />
        <Tuile libelle="Taux d'ouverture" valeur={pct(s.totaux.ouvreurs, s.totaux.envoyes)} sous="tous numéros, estimation haute" />
        <Tuile libelle="Taux de clic" valeur={pct(s.totaux.cliqueurs, s.totaux.envoyes)} sous={`${s.desabonnes.length} désabonné${s.desabonnes.length > 1 ? "s" : ""} au total`} />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2 text-base">
            Prochain numéro
            {p ? <Statut n={p} /> : null}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {p ? (
            <>
              <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-xs text-muted-foreground">Numéro</dt>
                  <dd>nº {p.numero}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Envoi</dt>
                  <dd>{quand(p.envoiAt)}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-xs text-muted-foreground">Sujet (clients)</dt>
                  <dd>{p.sujetClients ?? "—"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Mise en page</dt>
                  <dd>{p.mise ? NOM_MISE[p.mise] : "—"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Contenu</dt>
                  <dd>{[p.projet, p.conseil, p.recette].filter(Boolean).join(" · ") || "—"}</dd>
                </div>
              </dl>
              {p.statut === "BLOQUEE" && (
                <div className="rounded-md border border-destructive-bord bg-destructive-doux p-3 text-sm text-destructive">
                  <p className="font-medium">Bloquée : {p.raisonBlocage ?? "?"}</p>
                  {p.problemes.length > 0 && (
                    <ul className="mt-1 list-disc pl-5">
                      {p.problemes.map((x) => (
                        <li key={x}>{x}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              {p.sujetClients && (
                <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                  <span className="text-muted-foreground">Aperçu :</span>
                  {EDITIONS.map((e) => (
                    <a key={e.cle} href={lienApercu(p.id, e.cle)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
                      {e.nom} <ExternalLink className="h-3 w-3" />
                    </a>
                  ))}
                </p>
              )}
              <div className="flex flex-wrap gap-2">
                {p.statut === "PRETE" && <BoutonInfolettre libelle="Bloquer l'envoi" variante="destructive" confirmation="Ce numéro ne partira pas mardi." action={actionBloquer.bind(null, p.id)} />}
                {p.statut === "BLOQUEE" && p.problemes.length === 0 && <BoutonInfolettre libelle="Débloquer" action={actionDebloquer.bind(null, p.id)} />}
                {p.sujetClients && <BoutonInfolettre libelle="M'envoyer un test" action={actionTest.bind(null, p.id)} succes="Les 3 éditions sont dans ta boîte." />}
                <BoutonInfolettre
                  libelle="Refaire ce numéro"
                  confirmation="Nouveaux textes rédigés par l'IA (≈ 1 min) ; l'aperçu actuel est remplacé."
                  action={actionPreparer}
                  succes="Nouveau numéro préparé : l'aperçu est aussi dans ta boîte."
                />
              </div>
            </>
          ) : (
            <div className="space-y-3 text-sm">
              <p className="text-muted-foreground">
                {s.active
                  ? `Pas encore préparé. Préparation automatique : ${quand(s.prochainePreparation)}. Mise en page prévue : ${NOM_MISE[s.prochaineMise]}.`
                  : "L'infolettre est en pause : rien n'est préparé ni envoyé."}
              </p>
              <BoutonInfolettre libelle="Préparer maintenant" confirmation="L'IA rédige le prochain numéro (≈ 1 min), l'aperçu arrive dans ta boîte." action={actionPreparer} succes="Numéro préparé." />
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Réglages</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-medium">{s.active ? "Active" : "En pause"}</p>
              <p className="text-muted-foreground">{s.active ? "Préparée chaque dimanche à 18 h, envoyée chaque mardi à 9 h." : "Aucun numéro n'est préparé ni envoyé tant qu'elle est en pause."}</p>
            </div>
            {s.active ? (
              <BoutonInfolettre libelle="Mettre en pause" confirmation="Plus rien ne partira jusqu'à la reprise." action={actionPause.bind(null, true)} />
            ) : (
              <BoutonInfolettre libelle="Reprendre" variante="default" action={actionPause.bind(null, false)} />
            )}
          </div>
          <dl className="grid gap-x-6 gap-y-3 border-t pt-4 sm:grid-cols-2">
            <div>
              <dt className="text-xs text-muted-foreground">Destinataires</dt>
              <dd>Clients avec courriel ; partenaires avec entente signée ou intéressés ; sous-traitants actifs.</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Mises en page</dt>
              <dd>Classique, Magazine, Cartes, Lettre, en rotation. Prochaine : {NOM_MISE[s.prochaineMise]}.</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Photos du projet de la semaine</dt>
              <dd>
                Dossier « Infolettre » dans{" "}
                <Link href="/documents" className="text-primary hover:underline">
                  Fichiers
                </Link>{" "}
                (ex. « Cuisine Lévis - avant.jpg », « Cuisine Lévis - après.jpg ») ; sinon les réalisations du site.
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Contrôles avant envoi</dt>
              <dd>Aucun prix ni montant, aucun nom de client, pas de répétition, liens et images vérifiés. Un échec bloque le numéro et te texte.</dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Numéros envoyés</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          {s.historique.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aucun numéro envoyé pour l&apos;instant. Les statistiques apparaîtront ici après le premier envoi.</p>
          ) : (
            s.historique.map((n) => (
              <div key={n.id} className="space-y-3 border-b pb-6 last:border-0 last:pb-0">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-medium">
                    nº {n.numero} · {jour(n.envoyeeAt)}
                    <span className="ml-2 text-sm font-normal text-muted-foreground">{n.mise ? NOM_MISE[n.mise] : ""}</span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {n.desabonnements} désabonnement{n.desabonnements > 1 ? "s" : ""}
                  </p>
                </div>
                <p className="text-sm text-muted-foreground">{[n.sujetClients, n.projet, n.recette].filter(Boolean).join(" · ")}</p>
                <LignesEditions editions={n.editions} />
                {n.liens.length > 0 && (
                  <div>
                    <p className="mb-1 text-xs font-medium text-muted-foreground">Liens cliqués</p>
                    <ul className="space-y-1 text-sm">
                      {n.liens.slice(0, 8).map((l) => (
                        <li key={l.url} className="flex justify-between gap-3">
                          <span className="truncate">{l.url}</span>
                          <span className="shrink-0 tabular-nums text-muted-foreground">
                            {l.personnes} pers. · {l.clics} clic{l.clics > 1 ? "s" : ""}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ))
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Désabonnés de l&apos;infolettre</CardTitle>
        </CardHeader>
        <CardContent>
          {s.desabonnes.length === 0 ? (
            <p className="text-sm text-muted-foreground">Personne ne s&apos;est désabonné.</p>
          ) : (
            <ul className="divide-y text-sm">
              {s.desabonnes.slice(0, 50).map((d, i) => (
                <li key={i} className="flex justify-between gap-3 py-2">
                  <span>
                    {d.nom} <span className="text-xs text-muted-foreground">· {d.type}</span>
                  </span>
                  <span className="text-muted-foreground">{jour(d.quand)}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-xs text-muted-foreground">Se désabonner de l&apos;infolettre ne coupe pas les autres courriels (référencement, suivis).</p>
        </CardContent>
      </Card>
    </div>
  );
}
