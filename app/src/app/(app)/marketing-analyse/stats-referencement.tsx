import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { TableauDonnees } from "@/components/ui/tableau-donnees";
import { chargerStatsPartenaires, type Entonnoir } from "@/lib/partenaires/stats";
import { cn } from "@/lib/utils";
import { prismaOrg } from "@/lib/organisation/db";
import { lienSignatureEntente } from "@/lib/partenaires/entente";

const pct = (n: number, d: number) => (d > 0 ? `${Math.round((n / d) * 1000) / 10} %` : "—");
/** Taux en nombre (tri et CSV du tableau commun) ; null quand rien n'a été contacté. */
const taux = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 1000) / 10 : null);
const delai = (h: number | null) => (h == null ? "—" : h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${Math.round(h * 10) / 10} h` : `${Math.round((h / 24) * 10) / 10} j`);
const fmtDate = (d: Date) =>
  new Intl.DateTimeFormat("fr-CA", { timeZone: "America/Toronto", dateStyle: "medium", timeStyle: "short" }).format(d);

function Tuile({ libelle, valeur, sous, ton }: { libelle: string; valeur: string; sous?: string; ton?: "bon" | "mauvais" }) {
  return (
    <div className="rounded-xl border bg-card p-4">
      <p className="text-xs text-muted-foreground">{libelle}</p>
      <p className={cn("mt-1 text-2xl font-semibold tabular-nums", ton === "bon" && "text-success", ton === "mauvais" && "text-destructive")}>{valeur}</p>
      {sous ? <p className="mt-0.5 text-xs text-muted-foreground">{sous}</p> : null}
    </div>
  );
}

function Barre({ libelle, n, max, detail }: { libelle: string; n: number; max: number; detail: string }) {
  return (
    <div className="grid grid-cols-[10rem_1fr_7rem] items-center gap-3 text-sm">
      <span className="truncate">{libelle}</span>
      <div className="h-3 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-primary" style={{ width: `${max > 0 ? Math.max((n / max) * 100, n > 0 ? 2 : 0) : 0}%` }} />
      </div>
      <span className="text-right tabular-nums text-muted-foreground">{detail}</span>
    </div>
  );
}

/** Statistiques de la campagne de référencement — affichées dans Marketing & analyse (#referencement). */
export async function StatsReferencement() {
  const [{ stats, file }, ententes] = await Promise.all([
    chargerStatsPartenaires(),
    (await prismaOrg()).db.ententePartenaire.findMany({
      orderBy: [{ signeeAt: { sort: "desc", nulls: "last" } }, { envoyeeAt: "desc" }],
      select: {
        id: true, statut: true, envoyeeAt: true, signeeAt: true, signataireNom: true,
        referrer: { select: { nom: true, agence: true, type: true } },
      },
    }),
  ]);
  const g = stats.global;
  const c = g.contactes;

  const entonnoir: { libelle: string; n: (e: Entonnoir) => number }[] = [
    { libelle: "Contactés", n: (e) => e.contactes },
    { libelle: "Ont répondu", n: (e) => e.reponses },
    { libelle: "Intéressés", n: (e) => e.interesses },
    { libelle: "Appel planifié", n: (e) => e.appels },
    { libelle: "Entente envoyée", n: (e) => e.ententesEnvoyees },
    { libelle: "Entente signée", n: (e) => e.ententesSignees },
  ];
  const maxJour = Math.max(1, ...stats.parJour.map((j) => j.envoyes));

  return (
    <section id="referencement" data-stats-referencement className="scroll-mt-6 space-y-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          Campagne de référencement (partenaires)
          <span className="ml-2 font-normal normal-case tracking-normal">depuis le début · taux calculés sur les partenaires contactés</span>
        </h2>
        <a href="/referencement" className="text-sm text-primary underline-offset-2 hover:underline">Liste des partenaires →</a>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tuile libelle="Partenaires contactés" valeur={String(c)} sous={`sur ${g.total} dans la liste · ${stats.messagesEnvoyes} messages envoyés`} />
        <Tuile libelle="Taux de réponse" valeur={pct(g.reponses, c)} sous={`${g.reponses} vraies réponses · ${g.autoReponses} réponses automatiques exclues`} ton="bon" />
        <Tuile libelle="Taux de STOP / désabonnement" valeur={pct(g.stops, c)} sous={`${g.stops} désabonnés`} ton={c > 0 && g.stops / c > 0.05 ? "mauvais" : undefined} />
        <Tuile libelle="Pas intéressés" valeur={pct(g.pasInteresses, c)} sous={`${g.pasInteresses} refus (sans désabonnement)`} />
        <Tuile libelle="Taux d'intérêt" valeur={pct(g.interesses, c)} sous={`${g.interesses} intéressés · ${pct(g.interesses, g.reponses)} des réponses`} ton="bon" />
        <Tuile libelle="Ententes envoyées" valeur={String(g.ententesEnvoyees)} sous={`${pct(g.ententesEnvoyees, c)} des contactés`} />
        <Tuile libelle="Ententes signées" valeur={String(g.ententesSignees)} sous={`${pct(g.ententesSignees, g.ententesEnvoyees)} des ententes envoyées · ${pct(g.ententesSignees, c)} des contactés`} ton="bon" />
        <Tuile libelle="Délai médian de réponse" valeur={delai(stats.delaiMedianHeures)} sous="entre le 1er message et la 1re réponse" />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Ententes ({ententes.filter((e) => e.statut === "SIGNEE").length} signée(s) sur {ententes.filter((e) => e.statut !== "ANNULEE").length})</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {ententes.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aucune entente envoyée pour l&apos;instant.</p>
          ) : (
            <TableauDonnees
              data-tableau="ententes-partenaires"
              exportCsv="ententes-partenaires"
              recherche={ententes.length > 15}
              colonnes={[
                { cle: "partenaire", titre: "Partenaire" },
                { cle: "type", titre: "Type" },
                { cle: "envoyee", titre: "Envoyée", type: "dateHeure" },
                { cle: "statut", titre: "Statut" },
                { cle: "signee", titre: "Signée par", secondaire: true },
                { cle: "actions", titre: "", triable: false, cherchable: false, csv: false },
              ]}
              lignes={ententes.map((e) => ({
                id: e.id,
                cellules: {
                  partenaire: {
                    v: e.referrer.agence ? `${e.referrer.nom} · ${e.referrer.agence}` : e.referrer.nom,
                    aff: <span data-entente={e.id}>{e.referrer.nom}{e.referrer.agence ? <span className="text-muted-foreground"> · {e.referrer.agence}</span> : null}</span>,
                  },
                  type: e.referrer.type,
                  envoyee: { v: e.envoyeeAt.toISOString(), aff: <span className="tabular-nums">{fmtDate(e.envoyeeAt)}</span> },
                  statut: {
                    v: e.statut === "SIGNEE" ? "Signée" : e.statut === "ANNULEE" ? "Annulée" : "En attente",
                    aff: (
                      <Badge variant={e.statut === "SIGNEE" ? "success-doux" : e.statut === "ANNULEE" ? "muted" : "warning-doux"}>
                        {e.statut === "SIGNEE" ? "✍️ Signée" : e.statut === "ANNULEE" ? "Annulée" : "En attente"}
                      </Badge>
                    ),
                  },
                  signee: e.signeeAt ? `${e.signataireNom ?? "—"} · ${fmtDate(e.signeeAt)}` : null,
                  actions: {
                    v: null,
                    aff: e.statut === "SIGNEE" ? (
                      <a href={lienSignatureEntente(e.id)} target="_blank" rel="noopener noreferrer" className="text-primary underline-offset-2 hover:underline">
                        Voir l&apos;entente signée ↗
                      </a>
                    ) : null,
                  },
                },
              }))}
            />
          )}
          <p className="mt-2 text-xs text-muted-foreground">La copie signée contient la signature, les coordonnées saisies par le partenaire, la date et l&apos;adresse IP de signature. Elle s&apos;imprime ou s&apos;enregistre en PDF depuis le navigateur.</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Entonnoir</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {entonnoir.map((e) => (
            <Barre key={e.libelle} libelle={e.libelle} n={e.n(g)} max={c} detail={`${e.n(g)} · ${pct(e.n(g), c)}`} />
          ))}
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Par canal</CardTitle>
          </CardHeader>
          <CardContent>
            <TableauDonnees
              data-tableau="referencement-par-canal"
              dense
              colonnes={[
                { cle: "canal", titre: "Canal" },
                { cle: "envoyes", titre: "Envoyés", type: "nombre", total: "somme" },
                { cle: "contactes", titre: "Contactés", type: "nombre", total: "somme" },
                { cle: "reponses", titre: "1res réponses", type: "nombre", total: "somme" },
                { cle: "stops", titre: "STOP", type: "nombre", total: "somme" },
              ]}
              lignes={stats.parCanal.map((k) => ({
                id: k.canal,
                cellules: {
                  canal: k.canal === "SMS" ? "Texto" : k.canal === "EMAIL" ? "Courriel" : k.canal,
                  envoyes: k.envoyes,
                  contactes: k.contactes,
                  reponses: { v: k.reponses, aff: <>{k.reponses} <span className="text-muted-foreground">({pct(k.reponses, k.contactes)})</span></> },
                  stops: k.stops,
                },
              }))}
            />
            <p className="mt-2 text-xs text-muted-foreground">Une réponse est attribuée au canal par lequel le partenaire a répondu en premier.</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Quel envoi fait répondre ?</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {stats.reponseApresMessage.length === 0 ? (
              <p className="text-sm text-muted-foreground">Aucune réponse pour l&apos;instant.</p>
            ) : (
              stats.reponseApresMessage.map((r) => (
                <Barre key={r.rang} libelle={r.rang === 1 ? "Après le 1er envoi" : `Après la ${r.rang - 1}${r.rang === 2 ? "re" : "e"} relance`} n={r.reponses} max={g.reponses} detail={`${r.reponses} · ${pct(r.reponses, g.reponses)}`} />
              ))
            )}
            <p className="pt-2 text-xs text-muted-foreground">
              File d&apos;attente : {file.premiersMessages} premiers messages et {file.relances} relances programmés
              {file.prochainEnvoi ? ` · prochain envoi ${fmtDate(file.prochainEnvoi)}` : ""}.
            </p>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Par type de partenaire</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <TableauDonnees
            data-tableau="referencement-par-type"
            exportCsv="referencement-par-type"
            dense
            colonnes={[
              { cle: "type", titre: "Type" },
              { cle: "contactes", titre: "Contactés", type: "nombre", total: "somme" },
              { cle: "reponse", titre: "Réponse", type: "pourcent" },
              { cle: "stop", titre: "STOP", type: "pourcent" },
              { cle: "pasInteresses", titre: "Pas intéressés", type: "nombre", total: "somme" },
              { cle: "interesses", titre: "Intéressés", type: "nombre", total: "somme" },
              { cle: "ententesEnvoyees", titre: "Ententes env.", type: "nombre", total: "somme" },
              { cle: "ententesSignees", titre: "Signées", type: "nombre", total: "somme" },
            ]}
            lignes={stats.parType.map((l) => ({
              id: l.type,
              cellules: {
                type: l.type,
                // Valeur brute = nombre de contactés (tri, CSV, total) ; le « / total » reste à l'affichage.
                contactes: { v: l.contactes, aff: <>{l.contactes} <span className="text-muted-foreground">/ {l.total}</span></> },
                reponse: { v: taux(l.reponses, l.contactes), aff: <>{pct(l.reponses, l.contactes)} <span className="text-muted-foreground">({l.reponses})</span></> },
                stop: { v: taux(l.stops, l.contactes), aff: <span className={cn(l.stops > 0 && "text-destructive")}>{pct(l.stops, l.contactes)} <span className="text-muted-foreground">({l.stops})</span></span> },
                pasInteresses: l.pasInteresses,
                interesses: l.interesses,
                ententesEnvoyees: l.ententesEnvoyees,
                ententesSignees: l.ententesSignees,
              },
            }))}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>14 derniers jours</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex h-40 items-end gap-1.5">
            {stats.parJour.map((j) => (
              <div key={j.jour} className="flex flex-1 flex-col items-center gap-1" title={`${j.jour} : ${j.envoyes} envoyés, ${j.reponses} réponses, ${j.stops} STOP`}>
                <span className="text-xs tabular-nums text-muted-foreground">{j.envoyes || ""}</span>
                <div className="relative w-full rounded-t bg-primary/25" style={{ height: `${(j.envoyes / maxJour) * 100}%`, minHeight: j.envoyes ? 2 : 0 }}>
                  {j.reponses > 0 ? <div className="absolute inset-x-0 bottom-0 rounded-t bg-success" style={{ height: `${Math.min(100, (j.reponses / Math.max(j.envoyes, 1)) * 100)}%`, minHeight: 3 }} /> : null}
                </div>
                <span className="text-xs text-muted-foreground">{j.jour.slice(8)}</span>
              </div>
            ))}
          </div>
          <p className="mt-3 flex flex-wrap gap-4 text-xs text-muted-foreground">
            <span><span className="mr-1 inline-block h-2 w-2 rounded-sm bg-primary/25" />Messages envoyés</span>
            <span><span className="mr-1 inline-block h-2 w-2 rounded-sm bg-success" />Réponses</span>
            <span>STOP : {stats.parJour.reduce((s, j) => s + j.stops, 0)} sur la période</span>
          </p>
        </CardContent>
      </Card>
    </section>
  );
}
