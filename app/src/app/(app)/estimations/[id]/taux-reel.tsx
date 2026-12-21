"use client";
/**
 * L9-01 — Pastille « Réel : 28 (6 chantiers) » à côté du taux d'une tâche dans l'éditeur d'estimation, et bouton
 * « Utiliser le réel » : pose un ajustement d'heures (TACHE / heures) sur chaque ligne de CETTE option qui calcule la
 * tâche, motif « Taux réel des chantiers… ». La bibliothèque ne change jamais (ça reste « Recalibrer » dans la
 * bibliothèque). Interne : rien de ceci ne va sur le PDF du client.
 */
import { cn } from "@/lib/utils";
import type { AjustementLigne, ResultatOption } from "@/lib/estimate/types";
import { heuresAvecTauxReel, motifTauxReel, PREFIXE_MOTIF_REEL, tonTauxReel, type TauxReel } from "@/lib/estimate/taux-reels";
import { confirmer } from "@/components/ui/confirmation";
import { ajusterLigne } from "../actions";

type Action = (f: () => Promise<{ ok: boolean; error?: string }>) => void;
const n2 = (x: number) => x.toLocaleString("fr-CA", { maximumFractionDigits: 2 });

const TONS = {
  gris: "border-border bg-muted text-muted-foreground",
  vert: "border-success-bord bg-success-doux text-success",
  orange: "border-warning-bord bg-warning-doux text-warning",
} as const;

export function TauxReelTache({ tache, reel, option, lignes, verrou, action }: {
  tache: ResultatOption["taches"][number];
  reel: TauxReel | undefined;
  option: ResultatOption;
  /** Lignes de l'option, dans l'ordre du calcul (detailLignes[].ligne = index + 1). */
  lignes: { id: string; ajustements: AjustementLigne[] }[];
  verrou: boolean;
  action: Action;
}) {
  if (!reel || reel.observations === 0) return null;
  const ton = tonTauxReel(reel, tache.tauxProduction);
  const texte = reel.tauxReel !== null ? `Réel : ${n2(reel.tauxReel)} (${reel.projets} chantier${reel.projets > 1 ? "s" : ""})` : `Réel : pas assez de chantiers (${reel.projets})`;
  const titre = `${reel.observations} mesure${reel.observations > 1 ? "s" : ""} sur ${reel.projets} chantier${reel.projets > 1 ? "s" : ""} terminé${reel.projets > 1 ? "s" : ""}, 12 derniers mois`
    + (reel.derniere ? ` · dernière : ${reel.derniere}` : "")
    + (reel.peuDeDonnees ? " · peu de données (moins de 3 chantiers)" : "");

  // Lignes de l'option qui calculent cette tâche, avec leurs heures calculées (avant ajustement).
  const cibles = (option.detailLignes ?? []).flatMap((dl) => {
    const t = dl.taches.find((x) => x.code === tache.code);
    const l = lignes[dl.ligne - 1];
    return t && l ? [{ ligne: l, heures: t.heures }] : [];
  });
  const ajustementDe = (l: { ajustements: AjustementLigne[] }) => l.ajustements.find((a) => a.type === "TACHE" && a.ref === tache.code && (a.champ ?? "heures") === "heures");
  const applique = cibles.length > 0 && cibles.every((c) => ajustementDe(c.ligne)?.motif?.startsWith(PREFIXE_MOTIF_REEL));
  const peutAppliquer = !verrou && reel.tauxReel !== null && cibles.length > 0 && !applique && Math.abs(reel.tauxReel - tache.tauxProduction) >= 0.005;

  const utiliser = async () => {
    const taux = reel.tauxReel;
    if (taux === null) return;
    const manuels = cibles.filter((c) => { const a = ajustementDe(c.ligne); return a && !a.motif?.startsWith(PREFIXE_MOTIF_REEL); });
    if (manuels.length && !(await confirmer({ titre: "Remplacer les heures entrées à la main?", message: `${tache.nom} : ${manuels.length} ligne(s) ont déjà des heures changées à la main. Elles seront remplacées par le calcul au taux réel.`, action: "Remplacer" }))) return;
    const motif = motifTauxReel(taux, tache.unite, reel.projets);
    action(async () => {
      for (const c of cibles) {
        const h = heuresAvecTauxReel(c.heures, tache.tauxProduction, taux);
        if (h === null) continue;
        const r = await ajusterLigne(c.ligne.id, { type: "TACHE", ref: tache.code, champ: "heures", valeur: h, motif });
        if (!r.ok) return r;
      }
      return { ok: true };
    });
  };
  const retirer = () => action(async () => {
    for (const c of cibles) {
      if (!ajustementDe(c.ligne)?.motif?.startsWith(PREFIXE_MOTIF_REEL)) continue;
      const r = await ajusterLigne(c.ligne.id, { type: "TACHE", ref: tache.code, champ: "heures", valeur: null });
      if (!r.ok) return r;
    }
    return { ok: true };
  });

  return (
    <span className="ml-1.5 inline-flex flex-wrap items-center gap-1 align-middle" data-taux-reel={tache.code}>
      <span title={titre} className={cn("whitespace-nowrap rounded-full border px-1.5 text-xs", TONS[ton])}>{texte}</span>
      {applique && <span className="whitespace-nowrap text-xs text-muted-foreground">réel appliqué</span>}
      {applique && !verrou && (
        <button type="button" className="whitespace-nowrap text-xs text-muted-foreground underline-offset-2 hover:underline" onClick={retirer} title="Revenir au taux de la bibliothèque pour cette estimation">Retirer</button>
      )}
      {peutAppliquer && (
        <button type="button" className="whitespace-nowrap rounded-full border px-1.5 text-xs hover:bg-muted" onClick={() => void utiliser()}
          title={`Heures de cette estimation recalculées à ${n2(reel.tauxReel ?? 0)} ${tache.unite}/h (la bibliothèque ne change pas)`}>
          Utiliser le réel
        </button>
      )}
    </span>
  );
}
