import { cn, formatCAD, formatDate } from "@/lib/utils";
import type { Projection } from "@/lib/projects/projection";

/**
 * Cockpit en tête de la fiche du projet (lot 6, L6-04, première vague) : l'argent du projet d'un coup d'œil — revenu
 * signé, coût prévu, coût réel à ce jour, coût projeté (coût à terminer) et marge finale prévue, facturé / encaissé,
 * prochaine échéance — et l'alerte d'écart de marge (seuil réglable, affichage seulement : rien n'est envoyé).
 * Rôles des finances seulement (la page ne le rend pas aux autres). Composant serveur, sans état.
 */
export function CockpitProjet({ p, prochaine, aujourdhui }: { p: Projection; prochaine: { numero: string; reste: number; le: string } | null; aujourdhui: string }) {
  const m = (v: number | null) => (v == null ? "—" : formatCAD(v));
  const pct = (v: number | null) => (v == null ? "" : ` (${v.toLocaleString("fr-CA")} %)`);
  const enRetard = !!prochaine && prochaine.le < aujourdhui;
  return (
    <section className="mb-6 rounded-lg border bg-card p-4" data-cockpit-projet aria-label="Où on en est : argent du projet">
      <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
        <Case libelle="Revenu signé (HT)" valeur={m(p.vendu)} detail={p.vendu == null ? "aucune soumission acceptée" : "soumissions acceptées + avenants"} />
        <Case libelle="Coût prévu" valeur={m(p.coutPrevu)} detail={p.margePrevuePct != null ? `marge prévue ${p.margePrevuePct.toLocaleString("fr-CA")} %` : undefined} />
        <Case libelle="Coût réel à ce jour" valeur={m(p.coutReel)} detail={p.avancementCoutsPct != null ? `${p.avancementCoutsPct} % du coût projeté` : undefined} />
        <Case
          libelle="Coût projeté"
          valeur={m(p.coutProjete)}
          detail={`à terminer : ${m(p.coutATerminer)}${p.resteMainOeuvreAuRythme != null ? ` · main-d'œuvre au rythme actuel : ${m(p.resteMainOeuvreAuRythme)} de plus` : ""}`}
          data="cout-projete"
        />
        <Case
          libelle="Marge finale prévue"
          valeur={`${m(p.margeFinale)}${pct(p.margeFinalePct)}`}
          detail={p.ecartPoints != null ? `${p.ecartPoints > 0 ? "+" : ""}${p.ecartPoints.toLocaleString("fr-CA")} point${Math.abs(p.ecartPoints) >= 2 ? "s" : ""} vs prévu` : undefined}
          ton={p.alerte?.niveau ?? null}
          data="marge-finale"
        />
        <Case libelle="Facturé (HT)" valeur={m(p.facture)} detail={p.resteAFacturer != null ? `reste à facturer : ${m(p.resteAFacturer)}` : undefined} />
        <Case libelle="Encaissé" valeur={m(p.encaisse)} detail="paiements reçus, taxes comprises" />
        <Case
          libelle="Prochaine échéance"
          valeur={prochaine ? formatDate(`${prochaine.le}T00:00:00Z`) : "—"}
          detail={prochaine ? `${prochaine.numero} · ${m(prochaine.reste)} à recevoir${enRetard ? " · en retard" : ""}` : "aucune facture à encaisser"}
          ton={enRetard ? "rouge" : null}
        />
      </div>
      {p.alerte && (
        <p className={cn("mt-3 border-t pt-3 text-sm font-medium", p.alerte.niveau === "rouge" ? "text-destructive" : "text-warning")} data-alerte-ecart={p.alerte.niveau}>
          {p.alerte.texte} Seuil : {p.seuilEcartPoints.toLocaleString("fr-CA")} points.
        </p>
      )}
      {p.limites.length > 0 && <p className="mt-2 text-xs text-muted-foreground">Projection : {p.limites.join(" ; ")}.</p>}
    </section>
  );
}

function Case({ libelle, valeur, detail, ton = null, data }: { libelle: string; valeur: string; detail?: string; ton?: "jaune" | "rouge" | null; data?: string }) {
  return (
    <div data-cockpit={data}>
      <p className="text-xs text-muted-foreground">{libelle}</p>
      <p className={cn("text-lg font-semibold tabular-nums", ton === "rouge" && "text-destructive", ton === "jaune" && "text-warning")}>{valeur}</p>
      {detail && <p className="text-xs text-muted-foreground">{detail}</p>}
    </div>
  );
}
