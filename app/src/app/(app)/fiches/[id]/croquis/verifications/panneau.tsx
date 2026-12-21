"use client";

/**
 * Panneau « Vérifications » du croquis (plan mesures-reekon § 7, lot F) : rapport lisible sur le chantier.
 * Gros textes, couleurs par jetons (à corriger / à surveiller / correct), chaque constat se déplie, et « Voir sur le
 * plan » renvoie la cible (« mur:<ref> », « element:<ref> », « piece ») au tableau blanc par `surMontrer`.
 * Calcul 100 % local (module pur) : il suit la saisie en direct, même hors ligne.
 */

import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, CircleHelp, MapPin, Ruler, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { FicheSaisie } from "@/lib/fiches/types";
import { LIBELLE_DOMAINE, LIBELLE_GRAVITE, nombre, type Constat, type Gravite } from "@/lib/fiches/verifications/commun";
import { rapportVerifications, type OptionsRapport } from "@/lib/fiches/verifications/rapport";

const TON: Record<Gravite, { carte: string; texte: string; Icone: typeof XCircle }> = {
  corriger: { carte: "border-destructive-bord bg-destructive-doux", texte: "text-destructive", Icone: XCircle },
  surveiller: { carte: "border-warning-bord bg-warning-doux", texte: "text-warning", Icone: AlertTriangle },
  ok: { carte: "border-success-bord bg-success-doux", texte: "text-success", Icone: CheckCircle2 },
};

export interface PanneauVerificationsProps {
  fiche: FicheSaisie;
  /** Montre la cible sur le plan (« mur:<ref> », « element:<ref> », « piece ») ; absent = pas de bouton. */
  surMontrer?: (cible: string) => void;
  /** Ouvre l'outil « Est-ce que ça rentre ? » ; absent = pas de bouton. */
  surOuvrirPassage?: () => void;
  options?: OptionsRapport;
}

export function PanneauVerifications({ fiche, surMontrer, surOuvrirPassage, options }: PanneauVerificationsProps) {
  const rapport = useMemo(() => rapportVerifications(fiche, options), [fiche, options]);
  const [ouvert, setOuvert] = useState<string | null>(null);
  const [voirOk, setVoirOk] = useState(false);
  const visibles = voirOk ? rapport.constats : rapport.constats.filter((c) => c.gravite !== "ok");
  const ton = TON[rapport.ton];

  return (
    <section className="space-y-3" data-verifications data-ton={rapport.ton} aria-label="Vérifications du relevé">
      <div className={cn("flex items-center gap-3 rounded-lg border p-3", ton.carte)} data-note-verifications={rapport.note}>
        <div className={cn("text-4xl font-bold tabular-nums", ton.texte)}>{rapport.note}</div>
        <div className="min-w-0 flex-1">
          <p className={cn("flex items-center gap-1 text-base font-semibold", ton.texte)}><ton.Icone className="h-5 w-5 shrink-0" />{rapport.ton === "ok" ? "Relevé sans problème" : LIBELLE_GRAVITE[rapport.ton]}</p>
          <p className="text-sm text-foreground">{rapport.resume}</p>
        </div>
      </div>

      {surOuvrirPassage && (
        <Button type="button" variant="outline" className="h-14 w-full text-base" data-ouvrir-passage onClick={surOuvrirPassage}>
          <Ruler className="h-5 w-5" /> Est-ce que ça rentre ?
        </Button>
      )}

      {visibles.length > 0 && (
        <ul className="space-y-2" data-liste-constats>
          {visibles.map((c) => (
            <CarteConstat key={c.id} constat={c} ouvert={ouvert === c.id} surBasculer={() => setOuvert((o) => (o === c.id ? null : c.id))} surMontrer={surMontrer} />
          ))}
        </ul>
      )}
      {rapport.compte.ok > 0 && (
        <Button type="button" variant="ghost" className="h-14 w-full text-base" data-voir-ok={voirOk ? "oui" : "non"} onClick={() => setVoirOk((v) => !v)}>
          {voirOk ? "Cacher ce qui est correct" : `Voir aussi ce qui est correct (${rapport.compte.ok})`}
        </Button>
      )}

      {rapport.manquantes.length > 0 && (
        <div className="space-y-2" data-mesures-manquantes={rapport.manquantes.length}>
          <h3 className="flex items-center gap-2 text-base font-semibold"><CircleHelp className="h-5 w-5 text-warning" /> Mesures manquantes</h3>
          <ul className="divide-y rounded-lg border">
            {rapport.manquantes.map((m) => (
              <li key={m.id} className="flex items-center gap-2 px-3 py-2" data-manquante={m.id}>
                <p className="min-w-0 flex-1 text-base">{m.message}</p>
                {surMontrer && m.cible && (
                  <Button type="button" variant="outline" className="h-14 shrink-0" aria-label="Voir sur le plan" onClick={() => surMontrer(m.cible!)}>
                    <MapPin className="h-5 w-5" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {rapport.lignes.length > 0 && (
        <div className="space-y-2" data-lignes-proposees={rapport.lignes.length}>
          <h3 className="text-base font-semibold">Proposé pour l&apos;estimation</h3>
          <p className="text-sm text-muted-foreground">Quantités seulement, à reprendre ou non dans l&apos;estimation.</p>
          <ul className="divide-y rounded-lg border">
            {rapport.lignes.map((l) => (
              <li key={`${l.code}|${l.unite}`} className="px-3 py-2" data-ligne-proposee={l.code}>
                <p className="flex items-baseline justify-between gap-2 text-base"><span className="font-medium">{l.libelle}</span><span className="shrink-0 tabular-nums">{nombre(l.quantite, 2)} {l.unite}</span></p>
                <p className="text-sm text-muted-foreground">{l.raison}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function CarteConstat({ constat: c, ouvert, surBasculer, surMontrer }: { constat: Constat; ouvert: boolean; surBasculer: () => void; surMontrer?: (cible: string) => void }) {
  const t = TON[c.gravite];
  return (
    <li className={cn("rounded-lg border", t.carte)} data-constat={c.id} data-gravite={c.gravite}>
      <button type="button" className="flex min-h-14 w-full items-start gap-3 px-3 py-3 text-left" aria-expanded={ouvert} onClick={surBasculer}>
        <t.Icone className={cn("mt-0.5 h-6 w-6 shrink-0", t.texte)} />
        <span className="min-w-0 flex-1">
          <span className="block text-xs font-medium uppercase tracking-wide text-muted-foreground">{LIBELLE_DOMAINE[c.domaine]} · {LIBELLE_GRAVITE[c.gravite]}</span>
          <span className="block text-base font-semibold text-foreground">{c.titre}</span>
          <span className="block text-base text-foreground">{c.phrase}</span>
        </span>
        <ChevronDown className={cn("mt-1 h-5 w-5 shrink-0 transition-transform", ouvert && "rotate-180")} />
      </button>
      {ouvert && (
        <div className="space-y-2 border-t px-3 py-3" data-detail-constat={c.id}>
          {c.details.length > 0 && (
            <ul className="list-disc space-y-1 pl-5 text-sm text-foreground">
              {c.details.map((d, i) => <li key={i}>{d}</li>)}
            </ul>
          )}
          {c.lignes.length > 0 && (
            <div className="space-y-1">
              <p className="text-sm font-semibold">Proposé pour l&apos;estimation</p>
              <ul className="space-y-1 text-sm">
                {c.lignes.map((l, i) => (
                  <li key={i} className="flex items-baseline justify-between gap-2"><span>{l.libelle}</span><span className="shrink-0 tabular-nums">{nombre(l.quantite, 2)} {l.unite}</span></li>
                ))}
              </ul>
            </div>
          )}
          {surMontrer && c.cible && (
            <Button type="button" variant="outline" className="h-14 w-full text-base" data-voir-sur-plan={c.cible} onClick={() => surMontrer(c.cible!)}>
              <MapPin className="h-5 w-5" /> Voir sur le plan
            </Button>
          )}
        </div>
      )}
    </li>
  );
}
