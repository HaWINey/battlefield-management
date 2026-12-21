"use client";

/**
 * Module 16 — onglet « Liste d'achat » de la fiche projet : articles regroupés par fournisseur puis par date requise,
 * statuts (à acheter → commandé → reçu, annulé), modification, ajout (texte libre ou matériau du catalogue), sélection
 * multiple (bon de commande, commandé / reçu), lien vers une facture fournisseur ou une dépense du projet.
 * Les montants ne sont montrés qu'aux rôles des finances (`showFinance`).
 */
import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { FileDown, Loader2, Pencil, Plus, ShoppingCart, Smartphone } from "lucide-react";
import type { LigneAchat } from "@/lib/projects/lecture";
import { ajouterAchat, creerBonCommande, lierAchat, modifierAchat, statutAchats, type ChampsAchat } from "@/app/(app)/projets/demarrage-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn, formatCAD } from "@/lib/utils";
import { ChoixListe, CLASSE_SELECT } from "./choix";
import { LIBELLE_MODE_ACHAT, LIBELLE_STATUT_ACHAT, erreurDe, fmtJour, fmtQuantite } from "./libelles";

export interface Reference { id: string; libelle: string }

export interface PropsListeAchat {
  projectId: string;
  achats: LigneAchat[];
  /** Fournisseurs actifs. */
  fournisseurs: Reference[];
  /** Matériaux actifs du catalogue (ajout d'un article). */
  materiaux: (Reference & { unite: string })[];
  /** Factures fournisseurs et dépenses du projet (lien « total réel ») : rôles des finances seulement. */
  factures: Reference[];
  depenses: Reference[];
  totalEstime: number;
  totalReel: number | null;
  showFinance: boolean;
  peutModifier: boolean;
}

const MODES = Object.keys(LIBELLE_MODE_ACHAT);
const STATUTS = Object.keys(LIBELLE_STATUT_ACHAT);
const VARIANTE_STATUT: Record<string, "outline" | "warning" | "success" | "muted"> = { A_ACHETER: "outline", COMMANDE: "warning", RECU: "success", ANNULE: "muted" };

export function ListeAchat(p: PropsListeAchat) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const [selection, setSelection] = useState<string[]>([]);
  const [annules, setAnnules] = useState(false);
  const [edition, setEdition] = useState<LigneAchat | null>(null);
  const [ajout, setAjout] = useState(false);

  const nbAnnules = p.achats.filter((a) => a.statut === "ANNULE").length;
  const visibles = p.achats.filter((a) => annules || a.statut !== "ANNULE");
  const actifs = p.achats.filter((a) => a.statut !== "ANNULE");
  const compte = (s: string) => actifs.filter((a) => a.statut === s).length;
  const enRetard = actifs.filter((a) => a.enRetard).length;

  const groupes = useMemo(() => {
    const m = new Map<string, { nom: string; lignes: LigneAchat[] }>();
    for (const a of visibles) {
      const k = a.vendorId ?? "";
      const g = m.get(k) ?? { nom: a.vendorId ? a.fournisseur ?? "Fournisseur" : "Fournisseur à préciser", lignes: [] };
      g.lignes.push(a);
      m.set(k, g);
    }
    return [...m.entries()]
      .sort(([a, x], [b, y]) => (a ? 0 : 1) - (b ? 0 : 1) || x.nom.localeCompare(y.nom, "fr"))
      .map(([k, g]) => ({ k, nom: g.nom, lignes: [...g.lignes].sort((a, b) => (a.dateRequise ?? "9999").localeCompare(b.dateRequise ?? "9999") || a.ordre - b.ordre) }));
  }, [visibles]);

  const faire = (fn: () => Promise<{ ok: boolean; error?: string }>, succes: string, apres?: () => void) =>
    demarrer(async () => {
      const r = await fn();
      const e = erreurDe(r);
      if (e) return void toast.error(e);
      toast.success(succes);
      apres?.();
      router.refresh();
    });

  const changerStatut = (ids: string[], statut: string) =>
    faire(() => statutAchats(ids, statut), ids.length > 1 ? `${ids.length} articles : ${LIBELLE_STATUT_ACHAT[statut].toLowerCase()}.` : `Article ${LIBELLE_STATUT_ACHAT[statut].toLowerCase()}.`, () => setSelection([]));

  const bonDeCommande = () =>
    demarrer(async () => {
      const r = await creerBonCommande(selection);
      const e = erreurDe(r);
      if (e) return void toast.error(e);
      const bons = "bons" in r && Array.isArray(r.bons) ? r.bons : [];
      toast.success(bons.length ? `Bon(s) de commande créé(s) en brouillon : ${bons.map((b) => `${b.numero} (${b.fournisseur})`).join(", ")}.` : "Bon de commande créé.");
      setSelection([]);
      router.refresh();
    });

  const basculer = (id: string, oui: boolean) => setSelection((s) => (oui ? [...new Set([...s, id])] : s.filter((x) => x !== id)));
  const pdf = (vendorId?: string) => `/api/projets/${encodeURIComponent(p.projectId)}/liste-achat${vendorId !== undefined ? `?vendorId=${encodeURIComponent(vendorId || "sans")}` : ""}`;
  const colonnes = 6 + (p.showFinance ? 2 : 0) + (p.peutModifier ? 2 : 0);

  return (
    <Card data-liste-achat>
      <CardContent className="space-y-4 pt-6">
        <div className="flex flex-wrap items-center gap-2">
          <p className="mr-auto text-sm">
            {actifs.length === 0 ? "Aucun article." : (
              <>
                {compte("A_ACHETER")} à acheter · {compte("COMMANDE")} commandé{compte("COMMANDE") > 1 ? "s" : ""} · {compte("RECU")} reçu{compte("RECU") > 1 ? "s" : ""}
                {enRetard > 0 && <span className="font-medium text-destructive"> · {enRetard} en retard</span>}
              </>
            )}
          </p>
          {p.peutModifier && (
            <Button size="sm" onClick={() => setAjout(true)} data-ajouter-achat><Plus className="h-4 w-4" /> Ajouter un article</Button>
          )}
          <Button asChild size="sm" variant="outline">
            <Link href={`/m/achats/${p.projectId}`}><Smartphone className="h-4 w-4" /> Vue magasin</Link>
          </Button>
          {actifs.length > 0 && (
            <Button asChild size="sm" variant="outline">
              <a href={pdf()} target="_blank" rel="noreferrer"><FileDown className="h-4 w-4" /> PDF par fournisseur</a>
            </Button>
          )}
          {p.showFinance && actifs.length > 0 && (
            <a href={`${pdf()}?prix=1`} target="_blank" rel="noreferrer" className="text-xs text-primary hover:underline">avec les prix</a>
          )}
        </div>

        {nbAnnules > 0 && (
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input type="checkbox" checked={annules} onChange={(e) => setAnnules(e.target.checked)} /> Afficher les articles annulés ({nbAnnules})
          </label>
        )}

        {p.peutModifier && selection.length > 0 && (
          <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-md border bg-muted/80 p-2 backdrop-blur" data-selection-achats>
            <span className="text-sm font-medium">{selection.length} sélectionné{selection.length > 1 ? "s" : ""}</span>
            <Button size="sm" variant="outline" disabled={enCours} onClick={() => changerStatut(selection, "COMMANDE")}>Marquer commandé</Button>
            <Button size="sm" variant="outline" disabled={enCours} onClick={() => changerStatut(selection, "RECU")}>Marquer reçu</Button>
            <Button size="sm" variant="outline" disabled={enCours} onClick={() => changerStatut(selection, "A_ACHETER")}>Remettre à acheter</Button>
            <Button size="sm" disabled={enCours} onClick={bonDeCommande} data-bon-commande><ShoppingCart className="h-4 w-4" /> Créer un bon de commande</Button>
            <Button size="sm" variant="ghost" onClick={() => setSelection([])}>Désélectionner</Button>
            {enCours && <Loader2 className="h-4 w-4 animate-spin" />}
          </div>
        )}

        {groupes.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            La liste d&apos;achat est vide.{p.peutModifier ? " Elle se remplit à la génération du plan, ou avec « Ajouter un article »." : ""}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr className="border-b">
                  {p.peutModifier && <th className="w-8 py-2" />}
                  <th className="py-2 pr-2 font-normal">Article</th>
                  <th className="py-2 pr-2 text-right font-normal">Quantité</th>
                  <th className="py-2 pr-2 font-normal">Unité</th>
                  {p.showFinance && <th className="py-2 pr-2 text-right font-normal">Prix estimé</th>}
                  {p.showFinance && <th className="py-2 pr-2 text-right font-normal">Montant</th>}
                  <th className="py-2 pr-2 font-normal">Commander au plus tard</th>
                  <th className="py-2 pr-2 font-normal">Mode</th>
                  <th className="py-2 pr-2 font-normal">Statut</th>
                  {p.peutModifier && <th className="w-8 py-2" />}
                </tr>
              </thead>
              {groupes.map((g) => {
                const ids = g.lignes.filter((l) => l.statut !== "ANNULE").map((l) => l.id);
                const tous = ids.length > 0 && ids.every((id) => selection.includes(id));
                let dateCourante: string | null | undefined;
                return (
                  <tbody key={g.k} data-groupe-fournisseur={g.k || "sans"}>
                    <tr className="bg-muted/50">
                      {p.peutModifier && (
                        <td className="py-2 pl-1">
                          <input type="checkbox" aria-label={`Sélectionner tout ${g.nom}`} checked={tous} disabled={!ids.length} onChange={(e) => setSelection((s) => (e.target.checked ? [...new Set([...s, ...ids])] : s.filter((x) => !ids.includes(x))))} />
                        </td>
                      )}
                      <td colSpan={colonnes - (p.peutModifier ? 1 : 0)} className="py-2 pr-2">
                        <span className="font-semibold">{g.nom}</span>
                        <span className="ml-2 text-xs text-muted-foreground">{g.lignes.length} article{g.lignes.length > 1 ? "s" : ""}</span>
                        {p.showFinance && <span className="ml-2 text-xs text-muted-foreground">{formatCAD(g.lignes.filter((l) => l.statut !== "ANNULE").reduce((s, l) => s + (l.montantEstime ?? 0), 0))}</span>}
                        {ids.length > 0 && <a href={pdf(g.k)} target="_blank" rel="noreferrer" className="ml-3 text-xs text-primary hover:underline">PDF</a>}
                      </td>
                    </tr>
                    {g.lignes.map((l) => {
                      const nouvelleDate = l.dateRequise !== dateCourante;
                      dateCourante = l.dateRequise;
                      return (
                        <LigneTableau key={l.id} l={l} p={p} enCours={enCours} entete={nouvelleDate ? l.dateRequise : undefined} colonnes={colonnes}
                          coche={selection.includes(l.id)} onCocher={(oui) => basculer(l.id, oui)}
                          onStatut={(s) => changerStatut([l.id], s)} onModifier={() => setEdition(l)} />
                      );
                    })}
                  </tbody>
                );
              })}
            </table>
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-x-6 gap-y-1 border-t pt-3 text-sm">
          {p.showFinance ? (
            <>
              <span>Total estimé : <strong className="tabular-nums">{formatCAD(p.totalEstime)}</strong></span>
              <span title="Factures fournisseurs et dépenses liées à des articles de la liste">Total réel (pièces liées) : <strong className="tabular-nums">{formatCAD(p.totalReel ?? 0)}</strong></span>
            </>
          ) : (
            <span className="text-muted-foreground">{actifs.length} article{actifs.length > 1 ? "s" : ""}</span>
          )}
        </div>
      </CardContent>

      {edition && <DialogueArticle p={p} ligne={edition} onClose={() => setEdition(null)} />}
      {ajout && <DialogueArticle p={p} ligne={null} onClose={() => setAjout(false)} />}
    </Card>
  );
}

function LigneTableau({ l, p, enCours, entete, colonnes, coche, onCocher, onStatut, onModifier }: {
  l: LigneAchat; p: PropsListeAchat; enCours: boolean; entete: string | null | undefined; colonnes: number;
  coche: boolean; onCocher: (oui: boolean) => void; onStatut: (s: string) => void; onModifier: () => void;
}) {
  const annule = l.statut === "ANNULE";
  return (
    <>
      {entete !== undefined && (
        <tr>
          <td colSpan={colonnes} className="pb-0.5 pt-2 text-xs font-medium text-muted-foreground">{entete ? `Requis le ${fmtJour(entete, "long")}` : "Sans date requise"}</td>
        </tr>
      )}
      <tr className={cn("border-b align-top", annule && "text-muted-foreground line-through decoration-1")} data-achat={l.id}>
        {p.peutModifier && (
          <td className="py-2 pl-1">
            {!annule && <input type="checkbox" aria-label={`Sélectionner ${l.description}`} checked={coche} onChange={(e) => onCocher(e.target.checked)} />}
          </td>
        )}
        <td className="py-2 pr-2">
          <span className="font-medium">{l.description}</span>
          <span className="ml-1 inline-flex flex-wrap gap-1 align-middle">
            {l.origine === "CONFIGURATEUR_3D" ? <Badge variant="outline" title="Tiré de la conception 3D signée">Configurateur 3D</Badge> : l.origine !== "AUTO_ESTIMATION" && <Badge variant="muted">ajouté</Badge>}
            {l.modifieManuellement && l.origine === "CONFIGURATEUR_3D" && <Badge variant="muted">modifié</Badge>}
            {l.modifieManuellement && l.origine === "AUTO_ESTIMATION" && <Badge variant="muted">modifié</Badge>}
            {l.purchaseOrderId && <Badge variant="outline">bon de commande</Badge>}
            {p.showFinance && (l.billId || l.expenseId) && <Badge variant="outline">pièce liée</Badge>}
          </span>
          {l.note && <span className="block text-xs text-muted-foreground">{l.note}</span>}
        </td>
        <td className="whitespace-nowrap py-2 pr-2 text-right tabular-nums">{fmtQuantite(l.quantite)}</td>
        <td className="py-2 pr-2">{l.unite}</td>
        {p.showFinance && <td className="whitespace-nowrap py-2 pr-2 text-right tabular-nums">{l.prixUnitaireEstime != null ? formatCAD(l.prixUnitaireEstime) : "—"}</td>}
        {p.showFinance && <td className="whitespace-nowrap py-2 pr-2 text-right tabular-nums">{l.montantEstime != null ? formatCAD(l.montantEstime) : "—"}</td>}
        <td className={cn("whitespace-nowrap py-2 pr-2", l.enRetard && "font-medium text-destructive")}>
          {fmtJour(l.dateCommandeAuPlusTard)}{l.enRetard && <span className="block text-xs">en retard</span>}
        </td>
        <td className="py-2 pr-2">{LIBELLE_MODE_ACHAT[l.mode] ?? l.mode}</td>
        <td className="py-2 pr-2">
          {p.peutModifier ? (
            <select aria-label="Statut" className="h-8 rounded-md border border-input bg-background px-2 text-xs no-underline" value={l.statut} disabled={enCours} onChange={(e) => onStatut(e.target.value)} data-statut-achat={l.id}>
              {STATUTS.map((s) => <option key={s} value={s}>{LIBELLE_STATUT_ACHAT[s]}</option>)}
            </select>
          ) : (
            <Badge variant={VARIANTE_STATUT[l.statut] ?? "outline"}>{LIBELLE_STATUT_ACHAT[l.statut] ?? l.statut}</Badge>
          )}
        </td>
        {p.peutModifier && (
          <td className="py-1">
            <Button size="icon" variant="ghost" className="h-8 w-8" onClick={onModifier} aria-label={`Modifier ${l.description}`}><Pencil className="h-4 w-4" /></Button>
          </td>
        )}
      </tr>
    </>
  );
}

// ── Ajouter / modifier un article ─────────────────────────────────────────────────────────────────────────────

function DialogueArticle({ p, ligne, onClose }: { p: PropsListeAchat; ligne: LigneAchat | null; onClose: () => void }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const [erreur, setErreur] = useState<string | null>(null);
  const [source, setSource] = useState<"libre" | "catalogue">("libre");
  const [materialId, setMaterialId] = useState("");
  const [f, setF] = useState({
    description: ligne?.description ?? "",
    quantite: ligne ? String(ligne.quantite) : "",
    unite: ligne?.unite ?? "",
    vendorId: ligne?.vendorId ?? "",
    prix: ligne?.prixUnitaireEstime != null ? String(ligne.prixUnitaireEstime) : "",
    dateRequise: ligne?.dateRequise ?? "",
    dateCommandeAuPlusTard: ligne?.dateCommandeAuPlusTard ?? "",
    mode: ligne?.mode ?? "RAMASSAGE",
    note: ligne?.note ?? "",
    billId: ligne?.billId ?? "",
    expenseId: ligne?.expenseId ?? "",
  });
  const maj = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));
  const materiau = p.materiaux.find((m) => m.id === materialId);

  const enregistrer = () =>
    demarrer(async () => {
      setErreur(null);
      if (!ligne) {
        if (source === "catalogue" && !materialId) return void setErreur("Choisissez un matériau du catalogue.");
        if (source === "libre" && !f.description.trim()) return void setErreur("Décrivez l'article.");
        const c: ChampsAchat = {
          description: f.description.trim() || undefined, quantite: f.quantite, unite: f.unite.trim() || undefined,
          materialId: source === "catalogue" ? materialId : null, vendorId: f.vendorId || null,
          dateRequise: f.dateRequise || null, dateCommandeAuPlusTard: f.dateCommandeAuPlusTard || null, mode: f.mode, note: f.note.trim() || null,
          ...(p.showFinance && f.prix.trim() ? { prixUnitaireEstime: f.prix } : {}),
        };
        const r = await ajouterAchat(p.projectId, c);
        const e = erreurDe(r);
        if (e) return void setErreur(e);
        toast.success("Article ajouté à la liste d'achat.");
        onClose();
        return void router.refresh();
      }

      // Modification : seulement les champs changés (chaque changement est inscrit à l'historique).
      const c: ChampsAchat = {};
      if (f.description.trim() && f.description.trim() !== ligne.description) c.description = f.description.trim();
      if (f.quantite !== String(ligne.quantite)) c.quantite = f.quantite;
      if (f.unite.trim() && f.unite.trim() !== ligne.unite) c.unite = f.unite.trim();
      if (f.vendorId !== (ligne.vendorId ?? "")) c.vendorId = f.vendorId || null;
      if (f.dateRequise !== (ligne.dateRequise ?? "")) c.dateRequise = f.dateRequise || null;
      if (f.dateCommandeAuPlusTard !== (ligne.dateCommandeAuPlusTard ?? "")) c.dateCommandeAuPlusTard = f.dateCommandeAuPlusTard || null;
      if (f.mode !== ligne.mode) c.mode = f.mode;
      if (f.note.trim() !== (ligne.note ?? "")) c.note = f.note.trim() || null;
      if (p.showFinance && f.prix !== (ligne.prixUnitaireEstime != null ? String(ligne.prixUnitaireEstime) : "")) c.prixUnitaireEstime = f.prix.trim() || null;
      const lien = p.showFinance && (f.billId !== (ligne.billId ?? "") || f.expenseId !== (ligne.expenseId ?? ""));
      if (!Object.keys(c).length && !lien) return void onClose();
      if (Object.keys(c).length) {
        const e = erreurDe(await modifierAchat(ligne.id, c));
        if (e) return void setErreur(e);
      }
      if (lien) {
        const e = erreurDe(await lierAchat(ligne.id, { billId: f.billId || null, expenseId: f.expenseId || null }));
        if (e) return void setErreur(e);
      }
      toast.success("Article modifié.");
      onClose();
      router.refresh();
    });

  const optionsFournisseurs = p.fournisseurs.map((v) => ({ valeur: v.id, libelle: v.libelle }));
  // Fournisseur actuel archivé (inactif) : gardé dans la liste pour ne pas l'effacer par mégarde.
  if (ligne?.vendorId && !optionsFournisseurs.some((o) => o.valeur === ligne.vendorId)) optionsFournisseurs.unshift({ valeur: ligne.vendorId, libelle: ligne.fournisseur ?? "Fournisseur actuel" });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{ligne ? "Modifier l'article" : "Ajouter un article"}</DialogTitle>
          {ligne && ligne.origine === "AUTO_ESTIMATION" && <DialogDescription>Un article modifié à la main n&apos;est plus touché par la régénération du plan.</DialogDescription>}
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          {!ligne && (
            <div className="flex gap-4 text-sm sm:col-span-2">
              <label className="flex items-center gap-2"><input type="radio" name="source" checked={source === "libre"} onChange={() => setSource("libre")} /> Texte libre</label>
              <label className="flex items-center gap-2"><input type="radio" name="source" checked={source === "catalogue"} onChange={() => setSource("catalogue")} disabled={!p.materiaux.length} /> Matériau du catalogue</label>
            </div>
          )}
          {!ligne && source === "catalogue" && (
            <div className="space-y-1 sm:col-span-2">
              <Label className="text-xs">Matériau</Label>
              <ChoixListe value={materialId} onChange={(v) => { setMaterialId(v); const m = p.materiaux.find((x) => x.id === v); if (m && !f.unite) maj("unite", m.unite); }} vide="— Choisir un matériau —" options={p.materiaux.map((m) => ({ valeur: m.id, libelle: m.libelle, detail: m.unite }))} aria-label="Matériau du catalogue" />
            </div>
          )}
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="achat-desc" className="text-xs">Article{!ligne && source === "catalogue" ? " (vide = nom du matériau)" : ""}</Label>
            <Input id="achat-desc" value={f.description} onChange={(e) => maj("description", e.target.value)} placeholder={materiau?.libelle} maxLength={300} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="achat-qte" className="text-xs">Quantité</Label>
            <Input id="achat-qte" inputMode="decimal" value={f.quantite} onChange={(e) => maj("quantite", e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="achat-unite" className="text-xs">Unité</Label>
            <Input id="achat-unite" value={f.unite} onChange={(e) => maj("unite", e.target.value)} placeholder={materiau?.unite ?? "unité"} maxLength={30} />
          </div>
          <div className="space-y-1 sm:col-span-2">
            <Label className="text-xs">Fournisseur</Label>
            <ChoixListe value={f.vendorId} onChange={(v) => maj("vendorId", v)} vide="— Fournisseur à préciser —" options={optionsFournisseurs} aria-label="Fournisseur" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="achat-requis" className="text-xs">Date requise</Label>
            <Input id="achat-requis" type="date" value={f.dateRequise} onChange={(e) => maj("dateRequise", e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="achat-commande" className="text-xs">Commander au plus tard</Label>
            <Input id="achat-commande" type="date" value={f.dateCommandeAuPlusTard} onChange={(e) => maj("dateCommandeAuPlusTard", e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="achat-mode" className="text-xs">Mode</Label>
            <select id="achat-mode" className={CLASSE_SELECT} value={f.mode} onChange={(e) => maj("mode", e.target.value)}>
              {MODES.map((m) => <option key={m} value={m}>{LIBELLE_MODE_ACHAT[m]}</option>)}
            </select>
          </div>
          {p.showFinance && (
            <div className="space-y-1">
              <Label htmlFor="achat-prix" className="text-xs">Prix unitaire estimé ($, avant taxes)</Label>
              <Input id="achat-prix" inputMode="decimal" value={f.prix} onChange={(e) => maj("prix", e.target.value)} />
            </div>
          )}
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="achat-note" className="text-xs">Note</Label>
            <Textarea id="achat-note" rows={2} value={f.note} onChange={(e) => maj("note", e.target.value)} maxLength={1000} />
          </div>
          {ligne && p.showFinance && (
            <>
              <div className="space-y-1">
                <Label className="text-xs">Facture fournisseur liée</Label>
                <ChoixListe value={f.billId} onChange={(v) => maj("billId", v)} vide="— Aucune —" options={p.factures.map((b) => ({ valeur: b.id, libelle: b.libelle }))} aria-label="Facture fournisseur liée" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Dépense liée</Label>
                <ChoixListe value={f.expenseId} onChange={(v) => maj("expenseId", v)} vide="— Aucune —" options={p.depenses.map((d) => ({ valeur: d.id, libelle: d.libelle }))} aria-label="Dépense liée" />
              </div>
              <p className="text-xs text-muted-foreground sm:col-span-2">Le total réel de la liste additionne les factures et dépenses liées (chacune une seule fois).</p>
            </>
          )}
        </div>
        {erreur && <p className="text-sm text-destructive" role="alert">{erreur}</p>}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={enCours}>Annuler</Button>
          <Button onClick={enregistrer} disabled={enCours}>{enCours && <Loader2 className="h-4 w-4 animate-spin" />}{ligne ? "Enregistrer" : "Ajouter"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
