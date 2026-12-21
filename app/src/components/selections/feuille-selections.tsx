"use client";

/**
 * Lot 8 (L8-02, côté bureau) — feuille de sélections d'un projet : liste par pièce, ajout rapide, « Proposer depuis la
 * liste d'achat », lien vers la tâche du Gantt, pastilles « en retard » / « bientôt ». Montants (allocation, coût réel,
 * écart) seulement si `finance`. Rien n'est envoyé ni montré au client.
 */
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { ChevronDown, ChevronUp, Loader2, Plus, ShoppingCart, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { confirmer } from "@/components/ui/confirmation";
import { cn, formatCAD, formatDate } from "@/lib/utils";
import { creerSelectionProjet, modifierSelectionProjet, statutSelectionProjet, supprimerSelectionProjet } from "@/app/(app)/projets/selections-actions";
import { LIBELLE_STATUT_SELECTION, STATUTS_SELECTION, grouperParPiece, type ChampsSelection, type ResumeSelections, type StatutSelection } from "@/lib/projects/selections";
import type { SelectionVue } from "@/lib/projects/selections-donnees";

type Tache = { id: string; nom: string; debut: string };
type Article = { id: string; description: string };

const champ = "h-9 rounded-md border bg-background px-2 text-sm";
const nombreOuNul = (v: string) => (v.trim() === "" ? null : Number(v.replace(/\s/g, "").replace(",", ".")));

function Pastille({ s }: { s: SelectionVue }) {
  if (s.urgence === "retard") return <span className="rounded-full bg-destructive-doux px-2 py-0.5 text-xs text-destructive">en retard{s.joursRestants != null ? ` de ${-s.joursRestants} j` : ""}</span>;
  if (s.urgence === "bientot") return <span className="rounded-full bg-warning-doux px-2 py-0.5 text-xs text-warning">{s.joursRestants === 0 ? "aujourd'hui" : `dans ${s.joursRestants} j`}</span>;
  return null;
}

export function FeuilleSelections({ projectId, selections, resume, taches, articles, finance, peutModifier }: {
  projectId: string;
  selections: SelectionVue[];
  resume: ResumeSelections;
  taches: Tache[];
  articles: Article[];
  finance: boolean;
  peutModifier: boolean;
}) {
  const router = useRouter();
  const [enCours, lancer] = useTransition();
  const [liste, setListe] = useState(selections);
  useEffect(() => setListe(selections), [selections]);
  const [titre, setTitre] = useState("");
  const [piece, setPiece] = useState("");
  const [tache, setTache] = useState("");
  const [allocation, setAllocation] = useState("");
  const [article, setArticle] = useState("");
  const [ouverte, setOuverte] = useState<string | null>(null);

  const executer = (f: () => Promise<{ ok: boolean; error?: string }>, apres?: () => void) =>
    lancer(async () => {
      const r = await f();
      if (!r.ok) { toast.error(r.error ?? "Erreur"); return; }
      apres?.();
      router.refresh();
    });

  const ajouter = () => {
    if (!titre.trim()) return;
    const c: ChampsSelection = { titre, piece: piece || null, scheduleTaskId: tache || null };
    if (finance && allocation.trim()) c.allocation = nombreOuNul(allocation);
    executer(() => creerSelectionProjet(projectId, c), () => { setTitre(""); setAllocation(""); setTache(""); });
  };
  const depuisAchat = () => {
    if (!article) return;
    executer(() => creerSelectionProjet(projectId, { shoppingItemId: article, piece: piece || null }), () => setArticle(""));
  };
  const statut = (s: SelectionVue, v: StatutSelection) => {
    setListe((l) => l.map((x) => (x.id === s.id ? { ...x, statut: v } : x)));
    executer(() => statutSelectionProjet(s.id, v));
  };
  const supprimer = async (s: SelectionVue) => {
    if (!(await confirmer(`Supprimer la sélection « ${s.titre} » ?`))) return;
    executer(() => supprimerSelectionProjet(s.id));
  };

  const groupes = grouperParPiece(liste);
  return (
    <div className="space-y-3 rounded-lg border bg-card p-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold">Ce que le client doit choisir</span>
        <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">{resume.aChoisir} à choisir sur {resume.total}</span>
        {resume.enRetard > 0 && <span className="rounded-full bg-destructive-doux px-2 py-0.5 text-xs text-destructive">{resume.enRetard} en retard</span>}
        {resume.bientot > 0 && <span className="rounded-full bg-warning-doux px-2 py-0.5 text-xs text-warning">{resume.bientot} cette semaine</span>}
        {finance && resume.total > 0 && (
          <span className={cn("rounded-full px-2 py-0.5 text-xs", resume.ecartTotal > 0 ? "bg-destructive-doux text-destructive" : "bg-muted text-muted-foreground")}>
            Allocations {formatCAD(resume.allocationTotale)} · écart {resume.ecartTotal > 0 ? "+" : ""}{formatCAD(resume.ecartTotal)}
          </span>
        )}
        {enCours && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
      </div>

      {peutModifier && (
        <div className="space-y-2">
          <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); ajouter(); }}>
            <Input value={titre} onChange={(e) => setTitre(e.target.value)} placeholder="Nouvelle sélection (ex. : Céramique de la douche)" className="min-w-56 flex-1" />
            <Input value={piece} onChange={(e) => setPiece(e.target.value)} placeholder="Pièce" className="w-36" />
            {taches.length > 0 && (
              <select value={tache} onChange={(e) => setTache(e.target.value)} className={cn(champ, "max-w-56")} aria-label="Tâche du Gantt qui en a besoin">
                <option value="">Tâche du Gantt (facultatif)</option>
                {taches.map((t) => <option key={t.id} value={t.id}>{t.nom} ({formatDate(t.debut)})</option>)}
              </select>
            )}
            {finance && <Input value={allocation} onChange={(e) => setAllocation(e.target.value)} placeholder="Allocation HT $" inputMode="decimal" className="w-36" />}
            <Button type="submit" size="sm" disabled={enCours || !titre.trim()}><Plus className="mr-1 h-4 w-4" />Ajouter</Button>
          </form>
          {articles.length > 0 && (
            <div className="flex flex-wrap gap-2">
              <select value={article} onChange={(e) => setArticle(e.target.value)} className={cn(champ, "min-w-56 flex-1")} aria-label="Article de la liste d'achat">
                <option value="">Proposer depuis la liste d&apos;achat…</option>
                {articles.map((a) => <option key={a.id} value={a.id}>{a.description}</option>)}
              </select>
              <Button type="button" size="sm" variant="outline" disabled={enCours || !article} onClick={depuisAchat}><ShoppingCart className="mr-1 h-4 w-4" />Créer la sélection</Button>
            </div>
          )}
        </div>
      )}

      {liste.length === 0 ? (
        <p className="py-3 text-center text-sm text-muted-foreground">Aucune sélection : ajoute ce que le client doit encore choisir (céramique, robinetterie, comptoir…).</p>
      ) : (
        groupes.map((g) => (
          <div key={g.piece}>
            <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{g.piece}</p>
            <ul className="divide-y rounded-md border">
              {g.selections.map((s) => (
                <li key={s.id} className="px-3 py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 flex-1 text-sm font-medium">{s.titre}</span>
                    <Pastille s={s} />
                    <span className="text-xs text-muted-foreground">
                      {s.limite ? `avant le ${formatDate(s.limite)}` : "sans date limite"}
                      {s.sourceLimite === "tache" && s.tache ? ` (${s.delaiCommandeJours} j avant la tâche)` : ""}
                    </span>
                    {peutModifier ? (
                      <select value={s.statut} onChange={(e) => statut(s, e.target.value as StatutSelection)} className={cn(champ, "h-8")} aria-label="Statut">
                        {STATUTS_SELECTION.map((v) => <option key={v} value={v}>{LIBELLE_STATUT_SELECTION[v]}</option>)}
                      </select>
                    ) : (
                      <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{LIBELLE_STATUT_SELECTION[s.statut as StatutSelection] ?? s.statut}</span>
                    )}
                    {peutModifier && (
                      <>
                        <button type="button" onClick={() => setOuverte(ouverte === s.id ? null : s.id)} aria-label="Modifier" className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted">
                          {ouverte === s.id ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                        </button>
                        <button type="button" onClick={() => void supprimer(s)} aria-label="Supprimer" className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-destructive">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </>
                    )}
                  </div>
                  <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                    {s.choix && <span>Choix : {s.choix}</span>}
                    {s.tache && <Link href={`/projets/${projectId}?onglet=travaux#echeancier`} className="hover:underline">Tâche : {s.tache.nom} ({formatDate(s.tache.debut)})</Link>}
                    {s.article && <span>Liste d&apos;achat : {s.article.description}</span>}
                    {finance && s.allocation != null && <span>Allocation {formatCAD(s.allocation)}</span>}
                    {finance && s.coutReel != null && <span>Coût réel {formatCAD(s.coutReel)}</span>}
                    {finance && s.ecart != null && <span className={s.ecart > 0 ? "text-destructive" : ""}>Écart {s.ecart > 0 ? "+" : ""}{formatCAD(s.ecart)}</span>}
                    {s.note && <span>{s.note}</span>}
                  </div>
                  {ouverte === s.id && (
                    <Modifier s={s} taches={taches} finance={finance} enCours={enCours} onEnregistrer={(c) => executer(() => modifierSelectionProjet(s.id, c), () => setOuverte(null))} />
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
    </div>
  );
}

function Modifier({ s, taches, finance, enCours, onEnregistrer }: { s: SelectionVue; taches: Tache[]; finance: boolean; enCours: boolean; onEnregistrer: (c: ChampsSelection) => void }) {
  const [v, setV] = useState({
    titre: s.titre, piece: s.piece ?? "", choix: s.choix ?? "", note: s.note ?? "", dateLimite: s.dateLimite ?? "",
    delai: String(s.delaiCommandeJours), tache: s.tache?.id ?? "",
    allocation: s.allocation == null ? "" : String(s.allocation), coutReel: s.coutReel == null ? "" : String(s.coutReel),
  });
  const maj = (k: keyof typeof v) => (e: { target: { value: string } }) => setV((x) => ({ ...x, [k]: e.target.value }));
  const enregistrer = () => {
    const c: ChampsSelection = {
      titre: v.titre, piece: v.piece || null, choix: v.choix || null, note: v.note || null, dateLimite: v.dateLimite || null,
      delaiCommandeJours: nombreOuNul(v.delai), scheduleTaskId: v.tache || null,
    };
    if (finance) { c.allocation = nombreOuNul(v.allocation); c.coutReel = nombreOuNul(v.coutReel); }
    onEnregistrer(c);
  };
  return (
    <form className="mt-2 grid gap-2 rounded-md bg-muted/40 p-2 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); enregistrer(); }}>
      <label className="text-xs">Titre<Input value={v.titre} onChange={maj("titre")} /></label>
      <label className="text-xs">Pièce<Input value={v.piece} onChange={maj("piece")} /></label>
      <label className="text-xs sm:col-span-2">Choix du client<Input value={v.choix} onChange={maj("choix")} placeholder="ex. : Carreau 12 x 24 gris pâle, joint charbon" /></label>
      <label className="text-xs">Tâche du Gantt
        <select value={v.tache} onChange={maj("tache")} className={cn(champ, "w-full")}>
          <option value="">Aucune</option>
          {taches.map((t) => <option key={t.id} value={t.id}>{t.nom} ({formatDate(t.debut)})</option>)}
        </select>
      </label>
      <label className="text-xs">Délai de commande (jours avant la tâche)<Input value={v.delai} onChange={maj("delai")} inputMode="numeric" /></label>
      <label className="text-xs">Date limite saisie (vide = d&apos;après la tâche)<Input type="date" value={v.dateLimite} onChange={maj("dateLimite")} /></label>
      <label className="text-xs">Note interne<Input value={v.note} onChange={maj("note")} /></label>
      {finance && <label className="text-xs">Allocation HT $<Input value={v.allocation} onChange={maj("allocation")} inputMode="decimal" /></label>}
      {finance && <label className="text-xs">Coût réel HT $<Input value={v.coutReel} onChange={maj("coutReel")} inputMode="decimal" /></label>}
      <div className="sm:col-span-2"><Button type="submit" size="sm" disabled={enCours || !v.titre.trim()}>Enregistrer</Button></div>
    </form>
  );
}
