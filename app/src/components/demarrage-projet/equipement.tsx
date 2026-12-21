"use client";

/**
 * Module 16 — équipement du projet : machinerie à nous, locations et petits outils, avec leurs dates. Statut :
 * à réserver → réservé → sur le chantier → retourné (ou annulé). Coûts estimés : rôles des finances seulement.
 */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Pencil, Plus } from "lucide-react";
import type { LigneEquipement } from "@/lib/projects/lecture";
import { ajouterEquipement, modifierEquipement, type ChampsEquipement } from "@/app/(app)/projets/demarrage-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn, formatCAD } from "@/lib/utils";
import { ChoixListe, CLASSE_SELECT } from "./choix";
import { LIBELLE_MODE_EQUIPEMENT, LIBELLE_STATUT_EQUIPEMENT, erreurDe, fmtPeriode } from "./libelles";

interface Reference { id: string; libelle: string }

export interface PropsEquipement {
  projectId: string;
  equipements: LigneEquipement[];
  /** Loueurs possibles (fournisseurs actifs). */
  fournisseurs: Reference[];
  /** Types d'équipement du catalogue (ajout). */
  types: Reference[];
  showFinance: boolean;
  peutModifier: boolean;
}

const STATUTS = Object.keys(LIBELLE_STATUT_EQUIPEMENT);
const MODES = Object.keys(LIBELLE_MODE_EQUIPEMENT);
const VARIANTE: Record<string, "outline" | "warning" | "success" | "muted" | "secondary"> = { A_RESERVER: "warning", RESERVE: "outline", SUR_CHANTIER: "success", RETOURNE: "muted", ANNULE: "muted" };

export function Equipement(p: PropsEquipement) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const [edition, setEdition] = useState<LigneEquipement | null>(null);
  const [ajout, setAjout] = useState(false);

  const statut = (e: LigneEquipement, s: string) =>
    demarrer(async () => {
      const err = erreurDe(await modifierEquipement(e.id, { statut: s }));
      if (err) return void toast.error(err);
      toast.success(`${e.description} : ${LIBELLE_STATUT_EQUIPEMENT[s].toLowerCase()}.`);
      router.refresh();
    });

  const total = p.equipements.filter((e) => e.statut !== "ANNULE").reduce((s, e) => s + (e.coutEstime ?? 0), 0);

  return (
    <Card data-equipement>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle className="text-base">Équipement</CardTitle>
        {p.peutModifier && <Button size="sm" variant="outline" onClick={() => setAjout(true)} data-ajouter-equipement><Plus className="h-4 w-4" /> Ajouter</Button>}
      </CardHeader>
      <CardContent>
        {p.equipements.length === 0 ? (
          <p className="py-4 text-center text-sm text-muted-foreground">Aucun équipement prévu.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="text-left text-xs text-muted-foreground">
                <tr className="border-b">
                  <th className="py-2 pr-2 font-normal">Équipement</th>
                  <th className="py-2 pr-2 font-normal">Dates</th>
                  <th className="py-2 pr-2 font-normal">Mode</th>
                  <th className="py-2 pr-2 font-normal">Loueur</th>
                  {p.showFinance && <th className="py-2 pr-2 text-right font-normal">Coût estimé</th>}
                  <th className="py-2 pr-2 font-normal">Statut</th>
                  {p.peutModifier && <th className="w-8 py-2" />}
                </tr>
              </thead>
              <tbody className="divide-y">
                {p.equipements.map((e) => (
                  <tr key={e.id} className={cn("align-top", e.statut === "ANNULE" && "text-muted-foreground line-through decoration-1")} data-equipement-ligne={e.id}>
                    <td className="py-2 pr-2">
                      <span className="font-medium">{e.description}</span>
                      {e.origine !== "AUTO_ESTIMATION" && <Badge variant="muted" className="ml-1">ajouté</Badge>}
                      {e.note && <span className="block text-xs text-muted-foreground">{e.note}</span>}
                    </td>
                    <td className="whitespace-nowrap py-2 pr-2">{fmtPeriode(e.debut, e.fin)}</td>
                    <td className="py-2 pr-2">{LIBELLE_MODE_EQUIPEMENT[e.mode] ?? e.mode}</td>
                    <td className="py-2 pr-2">{e.mode === "LOCATION" ? e.loueur ?? <span className="text-warning">à choisir</span> : "—"}</td>
                    {p.showFinance && <td className="whitespace-nowrap py-2 pr-2 text-right tabular-nums">{e.coutEstime != null ? formatCAD(e.coutEstime) : "—"}</td>}
                    <td className="py-2 pr-2">
                      {p.peutModifier ? (
                        <select aria-label="Statut" className="h-8 rounded-md border border-input bg-background px-2 text-xs" value={e.statut} disabled={enCours} onChange={(x) => statut(e, x.target.value)}>
                          {STATUTS.map((s) => <option key={s} value={s}>{LIBELLE_STATUT_EQUIPEMENT[s]}</option>)}
                        </select>
                      ) : (
                        <Badge variant={VARIANTE[e.statut] ?? "outline"}>{LIBELLE_STATUT_EQUIPEMENT[e.statut] ?? e.statut}</Badge>
                      )}
                    </td>
                    {p.peutModifier && (
                      <td className="py-1">
                        <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => setEdition(e)} aria-label={`Modifier ${e.description}`}><Pencil className="h-4 w-4" /></Button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {p.showFinance && p.equipements.length > 0 && (
          <p className="mt-3 border-t pt-3 text-right text-sm">Coût estimé de l&apos;équipement : <strong className="tabular-nums">{formatCAD(total)}</strong></p>
        )}
        {enCours && <Loader2 className="mt-2 h-4 w-4 animate-spin text-muted-foreground" />}
      </CardContent>
      {edition && <DialogueEquipement p={p} e={edition} onClose={() => setEdition(null)} />}
      {ajout && <DialogueEquipement p={p} e={null} onClose={() => setAjout(false)} />}
    </Card>
  );
}

function DialogueEquipement({ p, e, onClose }: { p: PropsEquipement; e: LigneEquipement | null; onClose: () => void }) {
  const router = useRouter();
  const [enCours, demarrer] = useTransition();
  const [erreur, setErreur] = useState<string | null>(null);
  const [f, setF] = useState({
    equipmentTypeId: e?.equipmentTypeId ?? "",
    description: e?.description ?? "",
    debut: e?.debut ?? "",
    fin: e?.fin ?? "",
    mode: e?.mode ?? "LOCATION",
    loueurVendorId: e?.loueurVendorId ?? "",
    cout: e?.coutEstime != null ? String(e.coutEstime) : "",
    note: e?.note ?? "",
  });
  const maj = (k: keyof typeof f, v: string) => setF((x) => ({ ...x, [k]: v }));

  const enregistrer = () =>
    demarrer(async () => {
      setErreur(null);
      if (!f.debut) return void setErreur("Date de début requise.");
      if (f.fin && f.fin < f.debut) return void setErreur("La fin est avant le début.");
      if (!e) {
        if (!f.description.trim() && !f.equipmentTypeId) return void setErreur("Décrivez l'équipement ou choisissez un type.");
        const c: ChampsEquipement = {
          equipmentTypeId: f.equipmentTypeId || null, description: f.description.trim() || undefined, debut: f.debut, fin: f.fin || f.debut, mode: f.mode,
          loueurVendorId: f.loueurVendorId || null, note: f.note.trim() || null, ...(p.showFinance && f.cout.trim() ? { coutEstime: f.cout } : {}),
        };
        const err = erreurDe(await ajouterEquipement(p.projectId, c));
        if (err) return void setErreur(err);
        toast.success("Équipement ajouté.");
        onClose();
        return void router.refresh();
      }
      const c: ChampsEquipement = {};
      if (f.description.trim() && f.description.trim() !== e.description) c.description = f.description.trim();
      if (f.debut !== e.debut) c.debut = f.debut;
      if ((f.fin || f.debut) !== e.fin) c.fin = f.fin || f.debut;
      if (f.mode !== e.mode) c.mode = f.mode;
      if (f.loueurVendorId !== (e.loueurVendorId ?? "")) c.loueurVendorId = f.loueurVendorId || null;
      if (f.note.trim() !== (e.note ?? "")) c.note = f.note.trim() || null;
      if (p.showFinance && f.cout !== (e.coutEstime != null ? String(e.coutEstime) : "")) c.coutEstime = f.cout.trim() || null;
      if (!Object.keys(c).length) return void onClose();
      const err = erreurDe(await modifierEquipement(e.id, c));
      if (err) return void setErreur(err);
      toast.success("Équipement modifié.");
      onClose();
      router.refresh();
    });

  const loueurs = p.fournisseurs.map((v) => ({ valeur: v.id, libelle: v.libelle }));
  if (e?.loueurVendorId && !loueurs.some((o) => o.valeur === e.loueurVendorId)) loueurs.unshift({ valeur: e.loueurVendorId, libelle: e.loueur ?? "Loueur actuel" });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{e ? "Modifier l'équipement" : "Ajouter de l'équipement"}</DialogTitle>
          {e && e.origine === "AUTO_ESTIMATION" && <DialogDescription>Un équipement modifié à la main n&apos;est plus touché par la régénération du plan.</DialogDescription>}
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          {!e && p.types.length > 0 && (
            <div className="space-y-1 sm:col-span-2">
              <Label className="text-xs">Type d&apos;équipement du catalogue (facultatif)</Label>
              <ChoixListe value={f.equipmentTypeId} onChange={(v) => maj("equipmentTypeId", v)} vide="— Aucun (texte libre) —" options={p.types.map((t) => ({ valeur: t.id, libelle: t.libelle }))} aria-label="Type d'équipement" />
            </div>
          )}
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="eq-desc" className="text-xs">Description{!e && f.equipmentTypeId ? " (vide = nom du type)" : ""}</Label>
            <Input id="eq-desc" value={f.description} onChange={(x) => maj("description", x.target.value)} maxLength={300} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="eq-debut" className="text-xs">Début</Label>
            <Input id="eq-debut" type="date" value={f.debut} onChange={(x) => maj("debut", x.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="eq-fin" className="text-xs">Fin (vide = même jour)</Label>
            <Input id="eq-fin" type="date" value={f.fin} onChange={(x) => maj("fin", x.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="eq-mode" className="text-xs">Mode</Label>
            <select id="eq-mode" className={CLASSE_SELECT} value={f.mode} onChange={(x) => maj("mode", x.target.value)}>
              {MODES.map((m) => <option key={m} value={m}>{LIBELLE_MODE_EQUIPEMENT[m]}</option>)}
            </select>
          </div>
          {p.showFinance && (
            <div className="space-y-1">
              <Label htmlFor="eq-cout" className="text-xs">Coût estimé ($, avant taxes)</Label>
              <Input id="eq-cout" inputMode="decimal" value={f.cout} onChange={(x) => maj("cout", x.target.value)} />
            </div>
          )}
          {f.mode === "LOCATION" && (
            <div className="space-y-1 sm:col-span-2">
              <Label className="text-xs">Loueur</Label>
              <ChoixListe value={f.loueurVendorId} onChange={(v) => maj("loueurVendorId", v)} vide="— À choisir —" options={loueurs} aria-label="Loueur" />
            </div>
          )}
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="eq-note" className="text-xs">Note</Label>
            <Textarea id="eq-note" rows={2} value={f.note} onChange={(x) => maj("note", x.target.value)} maxLength={1000} />
          </div>
        </div>
        {erreur && <p className="text-sm text-destructive" role="alert">{erreur}</p>}
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={enCours}>Annuler</Button>
          <Button onClick={enregistrer} disabled={enCours}>{enCours && <Loader2 className="h-4 w-4 animate-spin" />}{e ? "Enregistrer" : "Ajouter"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
