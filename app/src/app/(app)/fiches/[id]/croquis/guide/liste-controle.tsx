"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Check, CircleDashed, Crosshair, Loader2, Square, SquareCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { FicheSaisie } from "@/lib/fiches/types";
import { evaluerListe, LIBELLE_METIER, metierDePiece, type CibleControle, type PointEvalue } from "@/lib/fiches/guide/listes-controle";
import { cocherControle, lireControle } from "../../../guide-actions";
import { PanneauGuide } from "./panneau-guide";

/**
 * LISTE DE CONTRÔLE du métier de la pièce, évaluée EN DIRECT sur la fiche ouverte (`fiche` = la saisie du
 * croquis, pas celle du serveur). Les points vérifiés par la fiche se cochent tout seuls ; les autres se
 * cochent d'un toucher (gardé au serveur). « Viser » demande à l'écran parent d'aller à la cible manquante.
 */
export function ListeControle({ ficheId, fiche, cochesInitiales, surViser, surFermer }: {
  ficheId: string;
  fiche: FicheSaisie;
  /** Cases déjà cochées si le parent les connaît ; sinon elles sont lues au serveur à l'ouverture. */
  cochesInitiales?: string[];
  /** Aller à la cible (le parent ferme ce panneau s'il le veut). Absent = pas de bouton « Viser ». */
  surViser?: (cible: CibleControle, point: PointEvalue) => void;
  surFermer: () => void;
}) {
  const [coches, setCoches] = useState<string[] | null>(cochesInitiales ?? null);
  const [envoi, setEnvoi] = useState<string | null>(null);
  useEffect(() => {
    if (cochesInitiales) return;
    let vivant = true;
    lireControle(ficheId)
      .then((r) => { if (vivant) setCoches(r.ok ? r.coches ?? [] : []); })
      .catch(() => { if (vivant) setCoches([]); });
    return () => { vivant = false; };
  }, [ficheId, cochesInitiales]);

  const r = useMemo(() => evaluerListe(fiche, coches ?? []), [fiche, coches]);
  const metier = metierDePiece(fiche.type);

  const basculer = async (p: PointEvalue) => {
    if (p.automatique || coches === null) return;
    const coche = p.statut !== "coche";
    const avant = coches;
    setCoches(coche ? [...avant, p.id] : avant.filter((x) => x !== p.id));
    setEnvoi(p.id);
    try {
      const res = await cocherControle(ficheId, p.id, coche);
      if (!res.ok) { setCoches(avant); toast.error(res.error ?? "Case refusée."); }
      else if (res.coches) setCoches(res.coches);
    } catch {
      setCoches(avant);
      toast.error("Pas de réseau : la case n'est pas gardée. Réessayez avec le réseau.");
    } finally { setEnvoi(null); }
  };

  const prochaine = r.prochaine;
  return (
    <PanneauGuide data="liste-controle" titre={`Liste de contrôle · ${LIBELLE_METIER[metier]}`} sousTitre={`${r.pourcentage} % · ${r.manquants} à mesurer · ${r.aCocher} à cocher`} surFermer={surFermer}
      pied={prochaine && surViser && prochaine.cible
        ? <Button type="button" className="h-14 w-full text-lg" data-liste-prochaine={prochaine.id} onClick={() => surViser(prochaine.cible!, prochaine)}><Crosshair className="h-5 w-5" /> Mesurer : {prochaine.libelle}</Button>
        : prochaine ? <p className="text-center text-base font-medium" data-liste-prochaine={prochaine.id}>Prochaine : {prochaine.libelle}</p>
        : <p className="flex items-center justify-center gap-2 text-base font-semibold text-success" data-liste-complete><Check className="h-5 w-5" /> Rien d&apos;oublié pour cette pièce</p>}>
      <div className="h-3 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={r.pourcentage} aria-valuemin={0} aria-valuemax={100} data-liste-pourcentage={r.pourcentage}>
        <div className={cn("h-full rounded-full transition-all", r.pourcentage === 100 ? "bg-success" : "bg-primary")} style={{ width: `${r.pourcentage}%` }} />
      </div>
      {coches === null && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Lecture des cases cochées…</p>}
      <ul className="divide-y rounded-lg border" data-liste-points>
        {r.points.map((p) => {
          const fait = p.statut === "fait" || p.statut === "coche";
          const Icone = p.automatique ? (fait ? Check : CircleDashed) : fait ? SquareCheck : Square;
          return (
            <li key={p.id} data-point={p.id} data-statut={p.statut} className="flex items-stretch gap-2 px-2 py-1">
              <button type="button" disabled={p.automatique || coches === null || envoi === p.id} onClick={() => void basculer(p)} aria-pressed={p.automatique ? undefined : fait}
                className={cn("flex min-h-14 flex-1 items-center gap-3 rounded-md px-1 text-left disabled:cursor-default", !p.automatique && "active:bg-muted")}>
                {envoi === p.id ? <Loader2 className="h-6 w-6 shrink-0 animate-spin" /> : <Icone className={cn("h-6 w-6 shrink-0", fait ? "text-success" : p.statut === "manquant" ? "text-warning" : "text-muted-foreground")} />}
                <span className="min-w-0">
                  <span className={cn("block text-base", p.importance === "essentiel" && !fait && "font-semibold")}>{p.libelle}</span>
                  {(p.detail || p.aide) && <span className="block text-xs text-muted-foreground">{p.detail ?? p.aide}</span>}
                  {!p.automatique && !fait && <span className="block text-xs text-muted-foreground">Touchez pour cocher</span>}
                </span>
              </button>
              {p.statut === "manquant" && p.cible && surViser && (
                <Button type="button" variant="outline" className="h-14 shrink-0 px-3" aria-label={`Mesurer : ${p.libelle}`} data-viser={p.id} onClick={() => surViser(p.cible!, p)}>
                  <Crosshair className="h-5 w-5" /> Viser
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-muted-foreground">Rond = vérifié par la fiche ; carré = à cocher à la main. Une case cochée ne cache jamais une mesure qui manque.</p>
    </PanneauGuide>
  );
}
