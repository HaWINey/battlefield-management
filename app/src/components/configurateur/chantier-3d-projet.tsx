"use client";

/**
 * Fiche projet, carte « Conception 3D signée » : la 3D signée sur le chantier (équipe seulement).
 *  - Liste d'achat (I3) : aperçu des écarts, puis « Mettre à jour la liste d'achat » ; relancer ne fait aucun doublon.
 *  - Tâches du Gantt (I4) : aperçu avec durées et dates, puis « Ajouter au plan » (n'écrase jamais une tâche existante).
 *  - Demande de prix aux fournisseurs (page existante, quantités de la liste d'achat) et liste des caissons (H4).
 */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CalendarPlus, Loader2, ShoppingCart } from "lucide-react";
import { Button } from "@/components/ui/button";
import { achats3dAction, taches3dAction } from "@/app/(app)/configurateurs/actions";

type Achats = {
  mode: "apercu" | "applique"; version: number; ecarts: { genre: string; texte: string }[]; aPreciser: string[]; rienAChanger: boolean;
  application?: { ajoutees: number; misesAJour: number; annulees: number; erreurs: string[] };
};
type Taches = {
  mode: "apercu" | "applique"; version: number; debut: string; hypotheses: string[];
  taches: { sourceRef: string; nom: string; dureeJours: number; debut: string; fin: string; calcul: string; sousTraitant: boolean; dejaAuPlan: boolean }[];
  application?: { creees: number; liens: number; erreurs: string[] };
};

const jour = (j: string) => new Date(`${j}T12:00:00Z`).toLocaleDateString("fr-CA", { day: "numeric", month: "short" });

export function Chantier3dProjet({ projectId, configurateurId }: { projectId: string; configurateurId: string }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const [achats, setAchats] = useState<Achats | null>(null);
  const [taches, setTaches] = useState<Taches | null>(null);
  const [debut, setDebut] = useState("");
  const [delai, setDelai] = useState(10);
  const [demolition, setDemolition] = useState(true);

  const lancerAchats = (appliquer: boolean) => demarrer(async () => {
    const r = await achats3dAction(projectId, appliquer);
    if (!r.ok) return void toast.error(r.error ?? "Impossible.");
    const a = r as unknown as Achats;
    setAchats(a);
    if (a.mode === "applique") {
      const x = a.application!;
      if (x.erreurs.length) toast.error(x.erreurs.join(" · "));
      else toast.success(`Liste d'achat : ${x.ajoutees} ajouté(s), ${x.misesAJour} mis à jour, ${x.annulees} annulé(s).`);
      router.refresh();
    }
  });
  const lancerTaches = (appliquer: boolean) => demarrer(async () => {
    const r = await taches3dAction(projectId, { appliquer, dateDebut: debut || null, demolition, delaiComptoirJours: delai });
    if (!r.ok) return void toast.error(r.error ?? "Impossible.");
    const t = r as unknown as Taches;
    setTaches(t);
    if (t.mode === "applique") {
      const x = t.application!;
      if (x.erreurs.length) toast.error(x.erreurs.join(" · "));
      else toast.success(`${x.creees} tâche(s) ajoutée(s) au plan, ${x.liens} lien(s).`);
      router.refresh();
    }
  });

  const aAjouter = taches?.taches.filter((t) => !t.dejaAuPlan).length ?? 0;
  return (
    <div className="mt-3 space-y-3 border-t pt-3 text-sm" data-chantier-3d>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" disabled={enCours} onClick={() => lancerAchats(false)} data-achats-3d><ShoppingCart className="h-4 w-4" /> Liste d&apos;achat depuis la 3D…</Button>
        <Button size="sm" variant="outline" disabled={enCours} onClick={() => lancerTaches(false)} data-taches-3d><CalendarPlus className="h-4 w-4" /> Tâches du Gantt depuis la 3D…</Button>
        <a className="text-xs text-primary hover:underline" href={`/fournisseurs/demande-prix?projet=${encodeURIComponent(projectId)}`}>Demander des prix aux fournisseurs</a>
        <a className="text-xs text-primary hover:underline" href={`/api/configurateurs/${configurateurId}/caissons?format=pdf&variante=anonyme`} target="_blank" rel="noreferrer">Caissons pour l&apos;ébéniste (PDF)</a>
        <a className="text-xs text-primary hover:underline" href={`/api/configurateurs/${configurateurId}/caissons?format=csv&variante=anonyme`}>CSV</a>
        {enCours && <Loader2 className="h-4 w-4 animate-spin" />}
      </div>

      {achats && (
        <div className="space-y-2 rounded-md border p-3 text-xs" data-apercu-achats-3d>
          <p className="font-medium">Liste d&apos;achat — conception signée, version {achats.version}{achats.mode === "applique" ? " (appliqué)" : ""}</p>
          {achats.rienAChanger && achats.mode === "apercu" ? <p>Rien à changer : la liste d&apos;achat suit déjà la 3D signée.</p> : (
            <ul className="list-disc space-y-0.5 pl-4">{achats.ecarts.filter((e) => e.genre !== "inchange").map((e, i) => <li key={i} className={e.genre === "garde" ? "text-muted-foreground" : undefined}>{e.texte}</li>)}</ul>
          )}
          {!!achats.aPreciser.length && <p className="text-muted-foreground">{achats.aPreciser.length} poste(s) sans produit du catalogue : ligne « à préciser » (relier le fini dans le catalogue des finis).</p>}
          {achats.mode === "apercu" && !achats.rienAChanger && <Button size="sm" disabled={enCours} onClick={() => lancerAchats(true)}>Mettre à jour la liste d&apos;achat</Button>}
        </div>
      )}

      {taches && (
        <div className="space-y-2 rounded-md border p-3 text-xs" data-apercu-taches-3d>
          <p className="font-medium">Tâches proposées — conception signée, version {taches.version}{taches.mode === "applique" ? " (ajoutées)" : ""}</p>
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-0.5">Début<input type="date" className="rounded border px-1 py-0.5" value={debut || taches.debut} onChange={(e) => setDebut(e.target.value)} /></label>
            <label className="flex flex-col gap-0.5">Fabrication du comptoir (jours ouvrables)<input type="number" min={0} max={120} className="w-20 rounded border px-1 py-0.5" value={delai} onChange={(e) => setDelai(Number(e.target.value))} /></label>
            <label className="flex items-center gap-1"><input type="checkbox" checked={demolition} onChange={(e) => setDemolition(e.target.checked)} /> Démolition</label>
            <Button size="sm" variant="ghost" disabled={enCours} onClick={() => lancerTaches(false)}>Recalculer</Button>
          </div>
          <div role="list">
            {taches.taches.map((t) => (
              <div key={t.sourceRef} role="listitem" className={`grid grid-cols-[1fr_auto_auto] gap-x-3 border-t py-1 ${t.dejaAuPlan ? "text-muted-foreground" : ""}`}>
                <span>
                  <span className="font-medium">{t.nom}</span>{t.sousTraitant ? " · sous-traitant" : ""}{t.dejaAuPlan ? " · déjà au plan" : ""}
                  <span className="block text-muted-foreground">{t.calcul}</span>
                </span>
                <span className="whitespace-nowrap">{t.dureeJours} j</span>
                <span className="whitespace-nowrap">{jour(t.debut)} → {jour(t.fin)}</span>
              </div>
            ))}
          </div>
          <ul className="list-disc pl-4 text-muted-foreground">{taches.hypotheses.map((h) => <li key={h}>{h}</li>)}</ul>
          {taches.mode === "apercu" && (aAjouter > 0
            ? <Button size="sm" disabled={enCours} onClick={() => lancerTaches(true)}>Ajouter au plan ({aAjouter})</Button>
            : <p>Toutes ces tâches sont déjà au plan.</p>)}
        </div>
      )}
    </div>
  );
}
