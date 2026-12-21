"use client";

/**
 * Feuille de temps d'équipe (L9-07, vague 21) — saisie au doigt (téléphone d'abord), aussi ouverte par le bureau depuis le
 * tableau du jour. Heures de chaque membre (pré-remplies par le pointage et le Gantt), quantité posée par tâche, taux réel
 * du jour (unités par heure-personne) à côté du taux de l'estimation. Écarts avec le pointage SIGNALÉS : la feuille ne
 * touche jamais au pointage (la paie). Aucun prix ni taux en dollars.
 */
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Loader2, Plus, Send, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { confirmer } from "@/components/ui/confirmation";
import { cn } from "@/lib/utils";
import { clePersonne, ecarts, heuresPointees, tauxParTache, texteEcart, type LigneFeuille } from "@/lib/terrain/feuille-equipe";
import type { VueFeuille } from "@/lib/terrain/feuille-equipe-serveur";
import { approuverFeuilleEquipe, enregistrerFeuilleEquipe, soumettreFeuilleEquipe } from "@/lib/terrain/feuille-equipe-actions";

interface Rangee { cle: number; type: "HEURES" | "QUANTITE"; resourceId: string | null; userId: string | null; scheduleTaskId: string | null; heures: string; quantite: string; unite: string }

const STATUT: Record<string, { libelle: string; variant: "muted" | "info-doux" | "success-doux" }> = {
  BROUILLON: { libelle: "Brouillon", variant: "muted" },
  SOUMISE: { libelle: "Soumise au bureau", variant: "info-doux" },
  APPROUVEE: { libelle: "Approuvée (verrouillée)", variant: "success-doux" },
};

const lireNombre = (s: string): number | null => {
  const t = s.trim().replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
};
const fmt = (n: number) => n.toLocaleString("fr-CA", { maximumFractionDigits: 2 });
const champ = "h-12 rounded-md border border-input bg-background px-3 text-base disabled:opacity-60";

let suivant = 1;
const versRangee = (l: LigneFeuille): Rangee => ({
  cle: suivant++, type: l.type, resourceId: l.resourceId ?? null, userId: l.userId ?? null, scheduleTaskId: l.scheduleTaskId ?? null,
  heures: l.heures == null ? "" : String(l.heures).replace(".", ","), quantite: l.quantite == null ? "" : String(l.quantite).replace(".", ","), unite: l.unite ?? "",
});
const versLigne = (r: Rangee): LigneFeuille =>
  r.type === "HEURES"
    ? { type: "HEURES", resourceId: r.resourceId, userId: r.userId, scheduleTaskId: r.scheduleTaskId, heures: lireNombre(r.heures) }
    : { type: "QUANTITE", scheduleTaskId: r.scheduleTaskId, quantite: lireNombre(r.quantite), unite: r.unite };

export function FeuilleEquipe({ vue }: { vue: VueFeuille }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const [rangees, setRangees] = useState<Rangee[]>(() => vue.lignes.map(versRangee));
  const [note, setNote] = useState(vue.feuille?.note ?? "");
  const [modifie, setModifie] = useState(vue.prerempli);
  const verrouillee = vue.feuille?.statut === "APPROUVEE";
  const lectureSeule = !vue.droits.ecrire || verrouillee;

  const noms = useMemo(() => new Map(vue.personnes.map((p) => [p.cle, p.nom])), [vue.personnes]);
  const nomTache = useMemo(() => new Map(vue.taches.map((t) => [t.id, t.nom])), [vue.taches]);
  const pointe = useMemo(() => heuresPointees(vue.pointages), [vue.pointages]);
  const lignes = rangees.map(versLigne);
  const lignesValides = lignes.map((l) => ({ ...l, heures: Number.isNaN(l.heures) ? null : l.heures, quantite: Number.isNaN(l.quantite) ? null : l.quantite }));
  const signaux = ecarts(lignesValides, vue.pointages);
  const taux = new Map(tauxParTache(lignesValides, vue.taches).map((t) => [t.scheduleTaskId, t]));
  const totalHeures = lignesValides.reduce((s, l) => s + (l.type === "HEURES" ? Number(l.heures ?? 0) : 0), 0);

  const changer = (cle: number, p: Partial<Rangee>) => { setModifie(true); setRangees((rs) => rs.map((r) => (r.cle === cle ? { ...r, ...p } : r))); };
  const retirer = (cle: number) => { setModifie(true); setRangees((rs) => rs.filter((r) => r.cle !== cle)); };
  const ajouterPersonne = (cle: string) => {
    const p = vue.personnes.find((x) => x.cle === cle);
    if (!p) return;
    setModifie(true);
    setRangees((rs) => [...rs, { cle: suivant++, type: "HEURES", resourceId: p.resourceId, userId: p.userId, scheduleTaskId: vue.taches.length === 1 ? vue.taches[0].id : null, heures: "", quantite: "", unite: "" }]);
  };
  const ajouterQuantite = (tacheId: string) => {
    const t = vue.taches.find((x) => x.id === tacheId);
    if (!t) return;
    setModifie(true);
    setRangees((rs) => [...rs, { cle: suivant++, type: "QUANTITE", resourceId: null, userId: null, scheduleTaskId: t.id, heures: "", quantite: "", unite: t.unite ?? "" }]);
  };

  async function enregistrer(): Promise<string | null> {
    if (lignes.some((l) => Number.isNaN(l.heures) || Number.isNaN(l.quantite))) {
      toast.error("Un nombre est mal écrit (ex. : 7,5).");
      return null;
    }
    const r = await enregistrerFeuilleEquipe({ projectId: vue.projet.id, jour: vue.jour, note, lignes });
    if (!r.ok) { toast.error(r.error ?? "Enregistrement refusé"); return null; }
    setModifie(false);
    return r.id ?? vue.feuille?.id ?? null;
  }

  const surEnregistrer = () => demarrer(async () => {
    if (await enregistrer()) { toast.success("Feuille enregistrée"); router.refresh(); }
  });

  const surSoumettre = () => demarrer(async () => {
    const id = modifie || !vue.feuille ? await enregistrer() : vue.feuille.id;
    if (!id) return;
    const r = await soumettreFeuilleEquipe(id);
    if (r.ok) { toast.success("Feuille envoyée au bureau"); router.refresh(); }
    else toast.error(r.error ?? "Envoi refusé");
  });

  const surApprouver = async () => {
    if (!(await confirmer({ titre: "Approuver la feuille ?", message: "Elle sera verrouillée et ses quantités serviront au calcul des taux de production réels. Le pointage (la paie) ne change pas.", action: "Approuver" }))) return;
    demarrer(async () => {
      const id = modifie || !vue.feuille ? await enregistrer() : vue.feuille.id;
      if (!id) return;
      const r = await approuverFeuilleEquipe(id);
      if (r.ok) { toast.success(r.observations ? `Feuille approuvée · ${r.observations} taux de production mis à jour` : "Feuille approuvée"); router.refresh(); }
      else toast.error(r.error ?? "Approbation refusée");
    });
  };

  const heuresRangees = rangees.filter((r) => r.type === "HEURES");
  const quantiteRangees = rangees.filter((r) => r.type === "QUANTITE");
  const tachesSansQuantite = vue.taches.filter((t) => !quantiteRangees.some((r) => r.scheduleTaskId === t.id));
  const statut = vue.feuille ? STATUT[vue.feuille.statut] : null;

  return (
    <div className="space-y-6" data-feuille-equipe>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {statut ? <Badge variant={statut.variant}>{statut.libelle}</Badge> : <Badge variant="muted">Pas encore enregistrée</Badge>}
        {vue.feuille?.chefNom && <span className="text-muted-foreground">Chef d&apos;équipe : {vue.feuille.chefNom}</span>}
        {vue.feuille?.approuveePar && <span className="text-muted-foreground">· approuvée par {vue.feuille.approuveePar}</span>}
        {vue.prerempli && !lectureSeule && <span className="text-muted-foreground">Proposée à partir du pointage et du Gantt : vérifie et enregistre.</span>}
        {!vue.droits.ecrire && !verrouillee && <span className="text-muted-foreground">Lecture seulement : c&apos;est le chef d&apos;équipe qui la remplit.</span>}
      </div>

      <section className="space-y-3">
        <h2 className="text-base font-semibold">Heures de l&apos;équipe <span className="font-normal text-muted-foreground">· total {fmt(totalHeures)} h</span></h2>
        {heuresRangees.length === 0 && <p className="text-sm text-muted-foreground">Personne d&apos;inscrit. Ajoute les membres de l&apos;équipe.</p>}
        <ul className="space-y-3">
          {heuresRangees.map((r) => {
            const k = clePersonne(r) ?? "";
            const p = pointe.get(k);
            return (
              <li key={r.cle} className="rounded-lg border bg-card p-3">
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-base font-medium">{noms.get(k) ?? "Personne"}</span>
                  <span className="text-sm text-muted-foreground">{p ? `pointé ${fmt(p.heures)} h${p.enCours ? " + en cours" : ""}` : "aucun pointage"}</span>
                  {!lectureSeule && (
                    <button type="button" onClick={() => retirer(r.cle)} className="inline-flex h-12 w-12 items-center justify-center rounded-md hover:bg-muted" aria-label="Retirer cette ligne">
                      <X className="h-5 w-5" />
                    </button>
                  )}
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-2 text-sm">
                    <input inputMode="decimal" value={r.heures} disabled={lectureSeule} onChange={(e) => changer(r.cle, { heures: e.target.value })} placeholder="0" aria-label="Heures" className={cn(champ, "w-24 text-right")} />
                    h
                  </label>
                  {vue.taches.length > 1 && (
                    <select value={r.scheduleTaskId ?? ""} disabled={lectureSeule} onChange={(e) => changer(r.cle, { scheduleTaskId: e.target.value || null })} aria-label="Tâche" className={cn(champ, "min-w-0 flex-1")}>
                      <option value="">Tâche : non précisée</option>
                      {vue.taches.map((t) => <option key={t.id} value={t.id}>{t.nom}</option>)}
                    </select>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        {!lectureSeule && (
          <select value="" onChange={(e) => ajouterPersonne(e.target.value)} aria-label="Ajouter quelqu'un" className={cn(champ, "w-full")}>
            <option value="">+ Ajouter quelqu&apos;un…</option>
            {vue.personnes.map((p) => <option key={p.cle} value={p.cle}>{p.nom}</option>)}
          </select>
        )}
        {signaux.length > 0 && (
          <div role="status" className="rounded-lg border border-warning-bord bg-warning-doux p-3 text-sm text-warning">
            <p className="flex items-center gap-2 font-medium"><AlertTriangle className="h-4 w-4" />Écart avec le pointage (signalé seulement, rien n&apos;est corrigé)</p>
            <ul className="mt-1 list-disc pl-5">{signaux.map((s) => <li key={s.cle}>{texteEcart(noms.get(s.cle) ?? "Personne", s)}</li>)}</ul>
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-base font-semibold">Quantités posées</h2>
        {quantiteRangees.length === 0 && <p className="text-sm text-muted-foreground">Aucune tâche ce jour-là au Gantt.</p>}
        <ul className="space-y-3">
          {quantiteRangees.map((r) => {
            const t = r.scheduleTaskId ? taux.get(r.scheduleTaskId) : undefined;
            return (
              <li key={r.cle} className="rounded-lg border bg-card p-3">
                <p className="text-base font-medium">{(r.scheduleTaskId && nomTache.get(r.scheduleTaskId)) || "Tâche"}</p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <input inputMode="decimal" value={r.quantite} disabled={lectureSeule} onChange={(e) => changer(r.cle, { quantite: e.target.value })} placeholder="Quantité" aria-label="Quantité posée" className={cn(champ, "w-32 text-right")} />
                  <input value={r.unite} disabled={lectureSeule} onChange={(e) => changer(r.cle, { unite: e.target.value })} placeholder="unité" aria-label="Unité" className={cn(champ, "w-24")} />
                  {!lectureSeule && (
                    <button type="button" onClick={() => retirer(r.cle)} className="ml-auto inline-flex h-12 w-12 items-center justify-center rounded-md hover:bg-muted" aria-label="Retirer cette quantité">
                      <X className="h-5 w-5" />
                    </button>
                  )}
                </div>
                {t && (
                  <p className="mt-2 text-sm text-muted-foreground" data-taux-reel>
                    {t.taux != null ? `Rythme du jour : ${fmt(t.taux)} ${t.unite}/h (${fmt(t.heures)} h)` : "Rythme du jour : indique la tâche de chaque personne pour le calculer"}
                    {t.tauxPrevu != null && ` · prévu à l'estimation : ${fmt(t.tauxPrevu)} ${t.unite}/h`}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
        {!lectureSeule && tachesSansQuantite.length > 0 && (
          <select value="" onChange={(e) => ajouterQuantite(e.target.value)} aria-label="Ajouter une quantité" className={cn(champ, "w-full")}>
            <option value="">+ Quantité pour une autre tâche…</option>
            {tachesSansQuantite.map((t) => <option key={t.id} value={t.id}>{t.nom}</option>)}
          </select>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-semibold">Note</h2>
        <Textarea value={note} disabled={lectureSeule} onChange={(e) => { setModifie(true); setNote(e.target.value); }} rows={3} className="text-base" placeholder="Pluie en après-midi, livraison en retard…" />
      </section>

      {!verrouillee && vue.droits.ecrire && (
        <div className="grid gap-3">
          <button type="button" disabled={enCours} onClick={surEnregistrer} className="flex min-h-14 w-full items-center justify-center gap-2 rounded-md bg-primary px-4 text-base font-semibold text-primary-foreground disabled:opacity-60">
            {enCours ? <Loader2 className="h-5 w-5 animate-spin" /> : <Plus className="h-5 w-5" />} Enregistrer
          </button>
          {vue.feuille?.statut !== "SOUMISE" && (
            <button type="button" disabled={enCours} onClick={surSoumettre} className="flex min-h-14 w-full items-center justify-center gap-2 rounded-md border px-4 text-base font-medium hover:bg-muted disabled:opacity-60">
              <Send className="h-5 w-5" /> Envoyer au bureau
            </button>
          )}
          {vue.droits.bureau && (
            <button type="button" disabled={enCours} onClick={surApprouver} className="flex min-h-14 w-full items-center justify-center gap-2 rounded-md border border-success-bord bg-success-doux px-4 text-base font-medium text-success disabled:opacity-60">
              <CheckCircle2 className="h-5 w-5" /> Approuver
            </button>
          )}
        </div>
      )}
    </div>
  );
}
