import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Encadre } from "@/components/ui/encadre";
import { TableauDonnees } from "@/components/ui/tableau-donnees";
import type { Entonnoir } from "@/lib/leads/historique-etapes";

/**
 * Cartes de l'entonnoir des leads (composants serveur), partagées par /leads/entonnoir et l'onglet Étapes de /rendement
 * (L7-04) : avertissement sur l'historique, « Jusqu'où les leads se rendent », « Pourquoi on les perd », « Temps passé
 * dans chaque étape ». La carte « Par source » reste à part (elle est dans l'onglet Sources de /rendement).
 */
export function CartesEntonnoir({ e }: { e: Entonnoir }) {
  return (
    <>
      <Encadre ton="info">
        L&apos;historique des étapes est gardé depuis le 2 décembre 2026. Pour les leads plus anciens, l&apos;entonnoir se fie à leur étape actuelle et le temps par étape ne compte que les passages faits depuis.
      </Encadre>

      <Card>
        <CardHeader className="pb-2"><CardTitle className="text-base">Jusqu&apos;où les leads se rendent</CardTitle></CardHeader>
        <CardContent className="space-y-3" data-entonnoir>
          {e.marches.map((m) => (
            <div key={m.cle} className="grid grid-cols-[9rem_1fr_auto] items-center gap-3 text-sm max-sm:grid-cols-[7rem_1fr_auto]">
              <span className="text-muted-foreground">{m.libelle}</span>
              <div className="h-6 overflow-hidden rounded bg-muted">
                <div className="h-full rounded bg-primary/80" style={{ width: `${Math.max(m.pctDuTotal, m.nombre ? 2 : 0)}%` }} />
              </div>
              <span className="w-28 text-right tabular-nums">
                <span className="font-semibold">{m.nombre}</span>
                {m.pctDeLaPrecedente !== null && <span className="ml-1.5 text-xs text-muted-foreground">({m.pctDeLaPrecedente.toLocaleString("fr-CA")} %)</span>}
              </span>
            </div>
          ))}
          <p className="text-xs text-muted-foreground">Entre parenthèses : part des leads de l&apos;étape précédente qui se rendent à celle-ci.</p>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">Pourquoi on les perd</CardTitle></CardHeader>
          <CardContent>
            <TableauDonnees
              data-tableau="raisons-perte"
              exportCsv="raisons-de-perte"
              vide="Aucun lead perdu sur la période."
              mobile="defilement"
              colonnes={[{ cle: "raison", titre: "Raison" }, { cle: "nombre", titre: "Leads", type: "nombre", total: "somme" }, { cle: "pct", titre: "Part", type: "pourcent" }]}
              lignes={e.pertes.map((p) => ({ id: p.raison, cellules: { raison: p.raison, nombre: p.nombre, pct: p.pct } }))}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">Temps passé dans chaque étape</CardTitle></CardHeader>
          <CardContent>
            <TableauDonnees
              data-tableau="temps-etapes"
              exportCsv="temps-par-etape"
              vide="Pas encore assez de passages d'une étape à l'autre depuis le début de l'historique."
              mobile="defilement"
              colonnes={[{ cle: "etape", titre: "Étape" }, { cle: "mediane", titre: "Médiane", type: "nombre", suffixe: "j" }, { cle: "moyenne", titre: "Moyenne", type: "nombre", suffixe: "j" }, { cle: "passages", titre: "Passages", type: "nombre" }]}
              lignes={e.tempsParEtape.map((t) => ({ id: t.etape, cellules: { etape: t.libelle, mediane: t.medianeJours, moyenne: t.moyenneJours, passages: t.passages } }))}
            />
          </CardContent>
        </Card>
      </div>
    </>
  );
}

/** Carte « Par source » (page /leads/entonnoir seulement). */
export function CarteParSource({ e }: { e: Entonnoir }) {
  return (
    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-base">Par source</CardTitle></CardHeader>
      <CardContent>
        <TableauDonnees
          data-tableau="sources-leads"
          exportCsv="leads-par-source"
          vide="Aucun lead sur la période."
          triInitial={{ cle: "leads", sens: "desc" }}
          colonnes={[
            { cle: "source", titre: "Source" },
            { cle: "leads", titre: "Leads", type: "nombre", total: "somme" },
            { cle: "rdv", titre: "Rendus au RDV", type: "nombre", total: "somme" },
            { cle: "gagnes", titre: "Gagnés", type: "nombre", total: "somme" },
            { cle: "taux", titre: "Taux gagné", type: "pourcent" },
          ]}
          lignes={e.parSource.map((s) => ({ id: s.source, cellules: { source: s.source, leads: s.leads, rdv: s.rdv, gagnes: s.gagnes, taux: s.tauxGagne } }))}
        />
      </CardContent>
    </Card>
  );
}
