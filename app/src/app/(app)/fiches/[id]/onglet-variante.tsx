"use client";

import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { ArrowLeft, ArrowRight, CheckCircle2, CircleAlert, CloudOff, Loader2, PenLine, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { CATALOGUE_ELEMENTS, ELEMENTS_DE_MUR, type ElementSaisie, type FicheSaisie, type Mesure, type TypeElementPiece } from "@/lib/fiches/types";
import { validerFiche } from "@/lib/fiches/validation";
import { calculerPlan } from "@/lib/fiches/geometrie";
import { rendrePlanCalculeSvg } from "@/lib/fiches/plan-svg";
import { mmEnTexte, type UniteAffichage } from "@/lib/fiches/unites";
import { FINIS, LIBELLE_CATEGORIE_FINI, type CategorieFini, type ChoixFinis, type Fini } from "@/lib/fiches/finis";
import { vueVariante, type VarianteSaisie } from "@/lib/fiches/variantes";
import {
  basculerElementRetire,
  basculerMurRetire,
  deplacerVariante,
  majVariante,
  renommerVariante,
  supprimerVariante,
} from "../variantes-actions";
import { Vue3dCarte } from "./vue-3d-carte";
import { CarteElement, elementVide, nouvelleRef } from "./element-formulaire";
import type { EtatSauvegardeVariante } from "./sauvegarde-variantes";
import { confirmer } from "@/components/ui/confirmation";

const heureFr = (d: Date) => new Intl.DateTimeFormat("fr-CA", { hour: "2-digit", minute: "2-digit" }).format(d).replace(":", " h ");

type Res = { ok: boolean; error?: string; variantes?: VarianteSaisie[] };

/** Une mesure de la PIÈCE, affichée en lecture seule avec son état (même code que le plan). */
function MesureLue({ m, unite }: { m: Mesure; unite: UniteAffichage }) {
  if (m.mm === null) return <span className="text-muted-foreground">? non mesurée</span>;
  return (
    <span className={cn("tabular-nums", m.etat === "ESTIMEE" && "text-warning")}>
      {m.etat === "ESTIMEE" ? "~" : ""}{mmEnTexte(m.mm, unite)}
      <span className="ml-1 text-xs text-muted-foreground">{m.etat === "CONFIRMEE" ? "confirmée" : "estimée"}</span>
    </span>
  );
}

export function OngletVariante({
  variante,
  piece,
  unite,
  surVariantes,
  surCorriger,
  elements,
  etatSauvegarde,
  surElements,
  reessayer,
}: {
  variante: VarianteSaisie;
  /** Saisie COURANTE de la pièce (mesures communes). */
  piece: FicheSaisie;
  unite: UniteAffichage;
  /** Éléments PROPRES à la variante (proposés) et leur sauvegarde automatique (tenue par le conteneur). */
  elements: ElementSaisie[];
  etatSauvegarde: EtatSauvegardeVariante;
  surElements: (maj: (els: ElementSaisie[]) => ElementSaisie[]) => void;
  reessayer: () => void;
  surVariantes: (vs: VarianteSaisie[], selection?: string | null) => void;
  surCorriger: (cible: { mur?: string; element?: string }) => void;
}) {
  const [pending, start] = useTransition();
  const [nom, setNom] = useState(variante.nom);
  const [elSel, setElSel] = useState<string | null>(null);
  const vue = useMemo(() => vueVariante(piece, variante, elements), [piece, variante, elements]);
  const plan = useMemo(() => calculerPlan(vue.saisie), [vue]);
  const svg = useMemo(
    () => rendrePlanCalculeSvg(plan, { unite, mursRetires: vue.mursRetires, elementsProposes: vue.proposes, elementSelectionne: elSel }),
    [plan, vue, unite, elSel],
  );
  const validation = useMemo(() => validerFiche(vue.saisie), [vue]);
  const typesPermis = (Object.keys(CATALOGUE_ELEMENTS) as TypeElementPiece[]).filter((t) => {
    const pc = CATALOGUE_ELEMENTS[t].pieces;
    return pc === "toutes" || pc.includes(piece.type);
  });
  const majEl = (ref: string, p: Partial<ElementSaisie>) => surElements((els) => els.map((e) => (e.ref === ref ? { ...e, ...p } : e)));
  function ajouterElement() {
    const ref = nouvelleRef();
    surElements((els) => [...els, elementVide(ref, typesPermis.find((t) => !ELEMENTS_DE_MUR.has(t)) ?? "FENETRE", null)]);
    setElSel(ref);
  }

  const appliquer = (action: () => Promise<Res>, apres?: (vs: VarianteSaisie[]) => void) =>
    start(async () => {
      const r = await action();
      if (!r.ok || !r.variantes) { toast.error(r.error ?? "Erreur"); return; }
      if (apres) apres(r.variantes); else surVariantes(r.variantes);
    });

  const changerFinis = (f: ChoixFinis) => appliquer(() => majVariante(variante.id, { finis: f }));

  const st = etatSauvegarde;
  return (
    <>
    <div
      role="status"
      aria-live="polite"
      data-sauvegarde-variante={st.statut}
      className={cn(
        "fixed bottom-20 right-4 z-40 flex max-w-[calc(100vw-2rem)] flex-wrap items-center justify-end gap-x-3 gap-y-1 rounded-lg border px-3 py-2 text-sm shadow-lg backdrop-blur md:bottom-6 md:right-6 md:max-w-md",
        st.statut === "echec" ? "border-warning/50 bg-warning-doux/95 text-warning"
          : st.statut === "bloque" ? "border-destructive/50 bg-destructive/10 text-destructive"
          : "bg-background/95",
      )}
    >
      <span className="flex items-center gap-2">
        {st.statut === "enregistre" && (<><CheckCircle2 className="h-4 w-4 text-success" /> {variante.nom} : enregistrée{st.le ? ` à ${heureFr(st.le)}` : ""}</>)}
        {st.statut === "en_attente" && (<><span className="h-2 w-2 rounded-full bg-warning" /> Modifications en attente…</>)}
        {st.statut === "enregistrement" && (<><Loader2 className="h-4 w-4 animate-spin" /> Enregistrement…</>)}
        {st.statut === "echec" && (<><CloudOff className="h-4 w-4" /> {st.message}</>)}
        {st.statut === "bloque" && (<><CircleAlert className="h-4 w-4" /> Non enregistré — {st.message}</>)}
      </span>
      {st.statut === "echec" && <Button type="button" size="sm" variant="outline" onClick={reessayer}>Réessayer</Button>}
    </div>
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <div className="space-y-6">
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base">Variante</CardTitle>
            <div className="flex items-center gap-1">
              {pending && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />}
              <Button type="button" size="icon" variant="ghost" title="Déplacer à gauche" disabled={pending} onClick={() => appliquer(() => deplacerVariante(variante.id, -1))}>
                <ArrowLeft className="h-4 w-4" />
              </Button>
              <Button type="button" size="icon" variant="ghost" title="Déplacer à droite" disabled={pending} onClick={() => appliquer(() => deplacerVariante(variante.id, 1))}>
                <ArrowRight className="h-4 w-4" />
              </Button>
              <Button
                type="button" size="sm" variant="ghost" className="text-destructive" disabled={pending}
                onClick={async () => {
                  if (!(await confirmer(`Supprimer la variante « ${variante.nom} » ? Ses choix seront perdus. Les mesures de la pièce ne changent pas.`))) return;
                  appliquer(() => supprimerVariante(variante.id), (vs) => surVariantes(vs, null));
                }}
              >
                <Trash2 className="h-4 w-4" /> Supprimer
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">Nom</Label>
              <Input
                className="h-9" value={nom} onChange={(e) => setNom(e.target.value)}
                onBlur={() => nom.trim() !== variante.nom && appliquer(() => renommerVariante(variante.id, nom))}
              />
            </div>
            <label className="flex items-start gap-2 text-sm">
              <Checkbox
                className="mt-0.5" checked={variante.partirDeZero} disabled={pending}
                onCheckedChange={(c) => appliquer(() => majVariante(variante.id, { partirDeZero: c === true }))}
              />
              <span>
                Partir de zéro
                <span className="block text-xs text-muted-foreground">
                  L&apos;aménagement existant (armoires, appareils…) est masqué ; l&apos;architecture reste (fenêtres, portes, ouvertures, radiateurs, plomberie, ventilation).
                </span>
              </span>
            </label>
            <div className="grid gap-2 sm:grid-cols-3">
              {(Object.keys(FINIS) as CategorieFini[]).map((cat) => (
                <label key={cat} className="space-y-1 text-xs text-muted-foreground">
                  {LIBELLE_CATEGORIE_FINI[cat]}
                  <select
                    className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground"
                    value={vue.finis[cat]} disabled={pending}
                    onChange={(e) => changerFinis({ ...vue.finis, [cat]: e.target.value })}
                  >
                    {(FINIS[cat] as readonly Fini[]).map((f) => <option key={f.cle} value={f.cle}>{f.libelle}</option>)}
                  </select>
                </label>
              ))}
            </div>
            <div className="space-y-1">
              <Label className="text-xs text-muted-foreground">Notes de la variante</Label>
              <Textarea
                rows={2} defaultValue={variante.notes ?? ""}
                onBlur={(e) => (e.target.value.trim() || null) !== variante.notes && appliquer(() => majVariante(variante.id, { notes: e.target.value }))}
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="space-y-2">
            <CardTitle className="text-base">Murs de la pièce</CardTitle>
            <p className="rounded-md border border-info/30 bg-info/10 p-2 text-xs text-info">
              Mesure commune à toutes les variantes : elle se corrige dans l&apos;onglet « Pièce — mesures ». Ici, on choisit seulement ce qui est retiré dans cette variante.
            </p>
          </CardHeader>
          <CardContent className="space-y-1">
            {piece.murs.map((m, i) => {
              const retire = vue.mursRetires.has(m.ref);
              return (
                <div key={m.ref} className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border px-3 py-2 text-sm", retire && "border-destructive/40 bg-destructive/5")}>
                  <span className="flex h-6 w-6 items-center justify-center rounded-full bg-muted text-xs font-bold">{i + 1}</span>
                  <span className="min-w-24 font-medium">{m.nom || `Mur ${i + 1}`}</span>
                  <MesureLue m={m.longueur} unite={unite} />
                  <span className="text-xs text-muted-foreground">mesure commune à toutes les variantes</span>
                  <span className="ml-auto flex items-center gap-3">
                    <button type="button" className="inline-flex items-center gap-1 text-xs text-primary hover:underline" onClick={() => surCorriger({ mur: m.ref })}>
                      <PenLine className="h-3 w-3" /> Corriger dans Pièce
                    </button>
                    <label className={cn("flex items-center gap-1.5 text-xs", retire && "font-medium text-destructive")}>
                      <Checkbox aria-label={`Mur ${i + 1} retiré dans cette variante`} checked={retire} disabled={pending} onCheckedChange={(c) => appliquer(() => basculerMurRetire(variante.id, m.ref, c === true))} />
                      retiré dans cette variante
                    </label>
                  </span>
                </div>
              );
            })}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="space-y-2">
            <CardTitle className="text-base">Éléments de la pièce</CardTitle>
            <p className="text-xs text-muted-foreground">Mesures communes à toutes les variantes. Ce que cette variante ajoute se saisit plus bas, dans « Éléments proposés ».</p>
          </CardHeader>
          <CardContent className="space-y-1">
            {piece.elements.length === 0 && <p className="text-sm text-muted-foreground">Aucun élément mesuré dans la pièce.</p>}
            {piece.elements.map((e) => {
              const raison = vue.masques.get(e.ref);
              const murIndex = piece.murs.findIndex((m) => m.ref === e.murRef);
              return (
                <div key={e.ref} className={cn("flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border px-3 py-2 text-sm", raison && "opacity-70")}>
                  <span className="font-medium">{e.nom || CATALOGUE_ELEMENTS[e.type].libelle}</span>
                  <span className="text-xs text-muted-foreground">{murIndex >= 0 ? `mur ${murIndex + 1}` : "non placé"}</span>
                  <span className="text-xs">largeur <MesureLue m={e.largeur} unite={unite} /></span>
                  <span className="ml-auto flex items-center gap-3">
                    <button type="button" className="inline-flex items-center gap-1 text-xs text-primary hover:underline" onClick={() => surCorriger({ element: e.ref })}>
                      <PenLine className="h-3 w-3" /> Corriger dans Pièce
                    </button>
                    {raison === "partir-de-zero" ? (
                      <span className="text-xs text-muted-foreground">masqué : partir de zéro</span>
                    ) : (
                      <label className={cn("flex items-center gap-1.5 text-xs", raison && "font-medium text-destructive")}>
                        <Checkbox aria-label={`${e.nom || CATALOGUE_ELEMENTS[e.type].libelle} retiré dans cette variante`} checked={raison === "retire"} disabled={pending} onCheckedChange={(c) => appliquer(() => basculerElementRetire(variante.id, e.ref, c === true))} />
                        retiré dans cette variante
                      </label>
                    )}
                  </span>
                </div>
              );
            })}
          </CardContent>
        </Card>

        <Card className="border-fuchsia-500/30">
          <CardHeader className="space-y-2">
            <div className="flex flex-row items-center justify-between gap-2">
              <CardTitle className="text-base">Éléments proposés — {variante.nom}</CardTitle>
              <Button type="button" variant="outline" size="sm" onClick={ajouterElement}><Plus className="h-4 w-4" /> Ajouter</Button>
            </div>
            <p className="rounded-md border border-fuchsia-500/30 bg-fuchsia-500/10 p-2 text-xs text-fuchsia-900 dark:text-fuchsia-200">
              Propres à cette variante : leurs dimensions sont <strong>proposées</strong>, pas mesurées (fuchsia sur le plan et en 3D).
              Ils peuvent se placer par rapport aux éléments de la pièce ; la pièce, elle, ne dépend jamais d&apos;eux.
            </p>
          </CardHeader>
          <CardContent className="space-y-3">
            {elements.length === 0 && <p className="text-sm text-muted-foreground">Aucun élément proposé. Armoires, îlot, appareils…</p>}
            {vue.saisie.elements.filter((e) => vue.proposes.has(e.ref)).map((e) => (
              <CarteElement
                key={e.ref}
                e={elements.find((x) => x.ref === e.ref) ?? e}
                murs={piece.murs.map((m, i) => ({ ref: m.ref, libelle: `${i + 1}. ${m.nom || `Mur ${i + 1}`}`, indisponible: vue.mursRetires.has(m.ref) ? "retiré dans cette variante" : undefined }))}
                references={vue.saisie.elements.filter((x) => x.ref !== e.ref && x.murRef && x.murRef === e.murRef)}
                tousElements={vue.saisie.elements}
                typesPermis={typesPermis}
                unite={unite}
                selectionne={elSel === e.ref}
                onFocus={() => setElSel(e.ref)}
                majEl={(p) => majEl(e.ref, p)}
                onRetirer={() => surElements((els) => els.filter((y) => y.ref !== e.ref).map((y) => (y.referenceRef === e.ref ? { ...y, relation: null, referenceRef: null } : y)))}
                problemes={(() => {
                  const liste = [...validation.erreurs, ...validation.avertissements].filter((p) => p.cible === `element:${e.ref}`);
                  return liste.length ? (
                    <ul className="mt-1 space-y-0.5">
                      {liste.map((p, k) => <li key={k} className={cn("text-xs", validation.erreurs.includes(p) ? "text-destructive" : "text-warning")}>{p.message}</li>)}
                    </ul>
                  ) : null;
                })()}
                propose
                etiquetteReference={(x) => `${x.nom || CATALOGUE_ELEMENTS[x.type].libelle}${vue.proposes.has(x.ref) ? " (proposé)" : " (pièce)"}`}
              />
            ))}
          </CardContent>
        </Card>
      </div>

      <div className="space-y-3 xl:sticky xl:top-4 xl:self-start">
        <Card>
          <CardHeader><CardTitle className="text-base">Plan — {variante.nom}</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {/* SVG produit par notre propre code (textes échappés). */}
            <div className="overflow-hidden rounded-md border bg-white" data-plan-variante dangerouslySetInnerHTML={{ __html: svg }} />
            {vue.mursRetires.size > 0 && <p className="text-xs text-destructive">Pointillé rouge : mur retiré dans cette variante (sa cote reste celle de la pièce).</p>}
            {vue.proposes.size > 0 && <p className="text-xs text-fuchsia-700 dark:text-fuchsia-400">Fuchsia : élément proposé dans cette variante — dimensions proposées, pas mesurées.</p>}
          </CardContent>
        </Card>
        <Vue3dCarte key={variante.id} fiche={vue.saisie} unite={unite} mursRetires={vue.mursRetires} elementsProposes={vue.proposes} finis={vue.finis} />
      </div>
    </div>
    </>
  );
}
